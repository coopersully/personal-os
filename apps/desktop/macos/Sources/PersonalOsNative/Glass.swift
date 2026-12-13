import AppKit
import WebKit

enum GlassOrigin {
  static func allows(_ url: URL) -> Bool {
    guard url.host == "localhost", url.user == nil, url.password == nil else { return false }
    if url.scheme == "tauri" { return url.port == nil }
    #if DEBUG
      return url.scheme == "http" && url.port == 5173
    #else
      return false
    #endif
  }
}

@_cdecl("personal_os_install_glass")
@MainActor public func installGlass(_ pointer: UnsafeRawPointer) {
  #if compiler(>=6.2)
    guard #available(macOS 26, *) else { return }
    let web = Unmanaged<WKWebView>.fromOpaque(pointer).takeUnretainedValue()
    guard let parent = web.superview else { return }
    let backdrop = NSView(frame: web.frame)
    backdrop.autoresizingMask = [.width, .height]
    backdrop.wantsLayer = true
    parent.addSubview(backdrop, positioned: .below, relativeTo: web)
    web.setValue(false, forKey: "drawsBackground")
    web.underPageBackgroundColor = .clear
    web.configuration.userContentController.addScriptMessageHandler(
      GlassBridge(backdrop), contentWorld: .page, name: "nohmiGlass")
    web.evaluateJavaScript("window.dispatchEvent(new Event('nohmi-glass-ready'))")
  #endif
}

// WKWebView can extend under the title bar. Anchor to the bottom of the visible
// CSS viewport, including when page zoom changes the ratio of points to pixels.
struct GlassViewport {
  let height: CGFloat
  let scale: CGFloat

  init?(width: CGFloat, height: CGFloat, bounds: CGRect) {
    guard width.isFinite, height.isFinite, width >= 1, height >= 1,
      bounds.width > 0, bounds.height > 0
    else { return nil }
    scale = bounds.width / width
    self.height = height * scale
    guard (0.1...10).contains(scale), self.height <= bounds.height + 2 * scale else { return nil }
  }

  func rect(_ frame: CGRect) -> CGRect {
    CGRect(
      x: frame.minX * scale, y: height - frame.maxY * scale,
      width: frame.width * scale, height: frame.height * scale)
  }
}

struct GlassSurface: Decodable {
  let x, y, width, height, radius: CGFloat
  let title: String?
  let primary, pressed: Bool?
  var floating, lens: Bool?
  var tint: UInt32?

  var actionColor: NSColor {
    guard floating == true, let tint, tint <= 0xffffff else { return .controlAccentColor }
    return NSColor(
      srgbRed: CGFloat(tint >> 16) / 255, green: CGFloat((tint >> 8) & 255) / 255,
      blue: CGFloat(tint & 255) / 255, alpha: 1)
  }

  var frame: CGRect { CGRect(x: x, y: y, width: width, height: height) }

  var valid: Bool {
    [x, y, width, height, radius].allSatisfy { $0.isFinite && abs($0) < 100000 }
      && width > 0 && height > 0 && radius >= 0 && radius <= min(width, height) / 2
      && (title.map { !$0.isEmpty && $0.count <= 40 } ?? true)
  }
}

#if compiler(>=6.2)
  @available(macOS 26, *)
  @MainActor private func glassIcon(_ name: String, directory: String, size: CGFloat) -> NSImage? {
    guard
      let url = Bundle.main.url(forResource: name, withExtension: "png", subdirectory: directory),
      let image = NSImage(contentsOf: url)
    else { return nil }
    image.size = NSSize(width: size, height: size)
    image.isTemplate = true
    return image
  }

  // AppKit owns the bezel and its active/inactive contrast. The original HTML
  // button remains the sole hit target, key view and accessibility element.
  @available(macOS 26, *)
  private final class ActionGlass: NSButton {
    override func hitTest(_ point: NSPoint) -> NSView? { nil }
    override var acceptsFirstResponder: Bool { false }
    override func isAccessibilityHidden() -> Bool { true }

    private var lastSurface: GlassSurface?

    func update(_ surface: GlassSurface) {
      if let lastSurface, lastSurface.title == surface.title,
        lastSurface.floating == surface.floating, lastSurface.tint == surface.tint,
        lastSurface.primary == surface.primary,
        lastSurface.pressed == surface.pressed, lastSurface.height == surface.height
      {
        return
      }
      lastSurface = surface
      bezelStyle = .glass
      controlSize = bounds.height >= 36 ? .large : .regular
      title = surface.title ?? ""
      tintProminence = surface.primary == true ? .primary : .none
      bezelColor = surface.primary == true ? surface.actionColor : nil
      highlight(surface.pressed == true)
    }
  }

  @available(macOS 26, *)
  private final class FloatingGlass: NSGlassEffectView {
    private static let calendar = glassIcon("Calendar", directory: "actions", size: 20)
    private static let chat = glassIcon("ChatRound", directory: "actions", size: 20)
    private static let plus = glassIcon("Plus", directory: "actions", size: 20)
    private let glyph = NSImageView()
    override func hitTest(_ point: NSPoint) -> NSView? { nil }
    override func isAccessibilityHidden() -> Bool { true }

    static func icon(_ title: String?) -> NSImage? {
      switch title {
      case "Choose date": return calendar
      case "Open agent chat": return chat
      default: return plus
      }
    }

    func update(_ surface: GlassSurface) {
      if contentView == nil {
        glyph.imageScaling = .scaleNone
        glyph.imageAlignment = .alignCenter
        glyph.setAccessibilityElement(false)
        contentView = glyph
      }
      glyph.frame = bounds
      glyph.image = Self.icon(surface.title)
      glyph.contentTintColor = .labelColor
      cornerRadius = min(bounds.width, bounds.height) / 2
      let pressed = surface.pressed == true
      tintColor =
        surface.primary == true
        ? surface.actionColor.withAlphaComponent(pressed ? 0.52 : 0.30)
        : (pressed ? NSColor.labelColor.withAlphaComponent(0.12) : nil)
    }
  }

  @available(macOS 26, *)
  private final class ActionGroup: NSGlassEffectContainerView {
    override func hitTest(_ point: NSPoint) -> NSView? { nil }
    override func isAccessibilityHidden() -> Bool { true }
  }

  @available(macOS 26, *)
  @MainActor private final class GlassBridge: NSObject, WKScriptMessageHandlerWithReply {
    private let backdrop: NSView
    private let actionGroup = ActionGroup()
    private let actionContent = NSView()
    private var views: [NSView] = []
    private let lens = NSGlassEffectView()
    private var lastLens: CGRect?
    private static let workspaceIcons = ["today", "tasks", "calendar", "mail", "finances"]
      .reduce(into: [String: NSImage]()) { icons, id in
        let file = id == "today" ? "index" : id
        icons[id] = glassIcon("light-\(file)-outline", directory: "workspace-menu", size: 21)
      }
    private var choice = -1
    private var showingMenu = false

    init(_ backdrop: NSView) { self.backdrop = backdrop }

    @objc private func selectItem(_ item: NSMenuItem) { choice = item.tag }

    func userContentController(
      _ controller: WKUserContentController, didReceive message: WKScriptMessage,
      replyHandler: @escaping (Any?, String?) -> Void
    ) {
      guard message.frameInfo.isMainFrame, let web = message.webView,
        let url = message.frameInfo.request.url, GlassOrigin.allows(url)
      else { return replyHandler(nil, "Unknown source") }
      let body = message.body as? [String: Any] ?? [:]
      guard let width = body["width"] as? CGFloat, let height = body["height"] as? CGFloat,
        let viewport = GlassViewport(width: width, height: height, bounds: web.bounds)
      else {
        // A menu request does not replace the last acknowledged decoration.
        if body["menu"] == nil { clear() }
        return replyHandler(nil, "Invalid viewport")
      }
      if let labels = body["menu"] as? [String] {
        guard !showingMenu, !labels.isEmpty, labels.count <= 32,
          let x = body["x"] as? CGFloat, let y = body["y"] as? CGFloat,
          (0...width).contains(x), (0...height).contains(y)
        else { return replyHandler(-1, nil) }
        let menu = NSMenu()
        let ids = body["workspaces"] as? [String] ?? []
        menu.minimumWidth = 232
        menu.font = .systemFont(ofSize: 15, weight: .medium)
        for (index, label) in labels.enumerated() {
          if label.isEmpty {
            menu.addItem(.separator())
            continue
          }
          let item = menu.addItem(
            withTitle: String(label.prefix(80)), action: #selector(selectItem), keyEquivalent: "")
          if ids.indices.contains(index) { item.image = Self.workspaceIcons[ids[index]] }
          item.target = self
          item.tag = index
          if index == body["active"] as? Int { item.state = .on }
        }
        choice = -1
        showingMenu = true
        let point = viewport.rect(CGRect(x: x, y: y, width: 0, height: 0)).origin
        // Keep the selected row at the switcher, as in an AppKit pop-up button.
        let selected = menu.items.first { $0.state == .on }
        menu.popUp(positioning: selected, at: point, in: backdrop)
        showingMenu = false
        return replyHandler(choice, nil)
      }

      guard let parent = web.superview,
        let frames = body["frames"] as? [[String: Any]], frames.count <= 32,
        JSONSerialization.isValidJSONObject(frames),
        let data = try? JSONSerialization.data(withJSONObject: frames), data.count <= 16384,
        let surfaces = try? JSONDecoder().decode([GlassSurface].self, from: data),
        surfaces.allSatisfy(\.valid),
        surfaces.allSatisfy({ $0.floating != true || FloatingGlass.icon($0.title) != nil })
      else {
        clear()
        return replyHandler(nil, "Invalid surfaces")
      }
      let dark = body["dark"] as? Bool == true
      backdrop.appearance = NSAppearance(named: dark ? .darkAqua : .aqua)
      backdrop.layer?.backgroundColor = NSColor(white: dark ? 0.09 : 0.965, alpha: 1).cgColor
      display(surfaces, in: viewport, web: web, parent: parent)
      replyHandler(true, nil)
    }

    private func clear() {
      lens.removeFromSuperview()
      lastLens = nil
      for view in views { view.removeFromSuperview() }
      views.removeAll()
      actionGroup.removeFromSuperview()
    }

    private func display(
      _ surfaces: [GlassSurface], in viewport: GlassViewport, web: WKWebView, parent: NSView
    ) {
      // Keep the rail lens separate so crossing a gap never rebuilds the other views.
      let selection = surfaces.first { $0.lens == true }
      let surfaces = surfaces.filter { $0.lens != true }
      let groupRect = surfaces.filter { $0.floating == true }.reduce(CGRect.null) {
        $0.union(viewport.rect($1.frame))
      }
      if groupRect.isNull {
        actionGroup.removeFromSuperview()
      } else {
        if actionGroup.superview == nil {
          actionGroup.contentView = actionContent
          actionGroup.spacing = 12
          parent.addSubview(actionGroup, positioned: .above, relativeTo: web)
        }
        actionGroup.frame = backdrop.convert(groupRect, to: parent)
        actionContent.frame = actionGroup.bounds
      }
      while views.count > surfaces.count { views.removeLast().removeFromSuperview() }
      for (index, surface) in surfaces.enumerated() {
        let floating = surface.floating == true
        let action = !floating && surface.title != nil
        if index == views.count || (views[index] is ActionGlass) != action
          || (views[index] is FloatingGlass) != floating
        {
          if index < views.count { views.remove(at: index).removeFromSuperview() }
          if floating {
            let glass = FloatingGlass(frame: .zero)
            glass.setAccessibilityElement(false)
            glass.setAccessibilityHidden(true)
            actionContent.addSubview(glass)
            views.insert(glass, at: index)
          } else if action {
            let button = ActionGlass(frame: .zero)
            button.setAccessibilityElement(false)
            button.setAccessibilityHidden(true)
            button.setAccessibilityChildren([])
            views.insert(button, at: index)
          } else {
            let glass = NSGlassEffectView()
            backdrop.addSubview(glass)
            views.insert(glass, at: index)
          }
        }
        let rect = viewport.rect(surface.frame)
        if let floating = views[index] as? FloatingGlass {
          floating.appearance = backdrop.appearance
          floating.frame = backdrop.convert(rect, to: actionContent)
          floating.update(surface)
        } else if let button = views[index] as? ActionGlass {
          button.appearance = backdrop.appearance
          if button.superview !== parent {
            parent.addSubview(button, positioned: .above, relativeTo: web)
          }
          button.frame = backdrop.convert(rect, to: parent)
          button.update(surface)
        } else if let glass = views[index] as? NSGlassEffectView {
          if glass.frame != rect { glass.frame = rect }
          glass.cornerRadius = surface.radius * viewport.scale
        }
      }
      guard let selection else {
        lens.removeFromSuperview()
        lastLens = nil
        return
      }
      let target = viewport.rect(selection.frame)
      guard target != lastLens else { return }
      if lens.superview == nil {
        backdrop.addSubview(lens)
        lens.tintColor = .labelColor.withAlphaComponent(0.12)
        // The macOS 26 SDK does not yet declare this macOS 27 property.
        if #available(macOS 27, *) { lens.setValue(true, forKey: "effectIsInteractive") }
      }
      lens.cornerRadius = min(target.width, target.height) / 2
      if lastLens == nil || NSWorkspace.shared.accessibilityDisplayShouldReduceMotion {
        lens.frame = target
      } else {
        NSAnimationContext.runAnimationGroup { context in
          context.duration = 0.14
          context.timingFunction = CAMediaTimingFunction(name: .easeOut)
          lens.animator().frame = target
        }
      }
      lastLens = target
    }
  }
#endif
