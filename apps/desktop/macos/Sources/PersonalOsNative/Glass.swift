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

  var frame: CGRect { CGRect(x: x, y: y, width: width, height: height) }

  var valid: Bool {
    [x, y, width, height, radius].allSatisfy { $0.isFinite && abs($0) < 100000 }
      && width > 0 && height > 0 && radius >= 0 && radius <= min(width, height) / 2
      && (title.map { !$0.isEmpty && $0.count <= 40 } ?? true)
  }
}

#if compiler(>=6.2)
  // AppKit owns the bezel and its active/inactive contrast. The original HTML
  // button remains the sole hit target, key view and accessibility element.
  @available(macOS 26, *)
  private final class ActionGlass: NSButton {
    override func hitTest(_ point: NSPoint) -> NSView? { nil }
    override var acceptsFirstResponder: Bool { false }
    override func isAccessibilityHidden() -> Bool { true }

    func update(_ surface: GlassSurface) {
      bezelStyle = .glass
      controlSize = bounds.height >= 36 ? .large : .regular
      title = surface.title ?? ""
      tintProminence = surface.primary == true ? .primary : .none
      bezelColor = surface.primary == true ? .controlAccentColor : nil
      highlight(surface.pressed == true)
    }
  }

  @available(macOS 26, *)
  @MainActor private final class GlassBridge: NSObject, WKScriptMessageHandlerWithReply {
    private let backdrop: NSView
    private var views: [NSView] = []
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
        for (index, label) in labels.enumerated() {
          if label.isEmpty {
            menu.addItem(.separator())
            continue
          }
          let item = menu.addItem(
            withTitle: String(label.prefix(80)), action: #selector(selectItem), keyEquivalent: "")
          item.target = self
          item.tag = index
          if index == body["active"] as? Int { item.state = .on }
        }
        choice = -1
        showingMenu = true
        let point = viewport.rect(CGRect(x: x, y: y, width: 0, height: 0)).origin
        menu.popUp(positioning: nil, at: point, in: backdrop)
        showingMenu = false
        return replyHandler(choice, nil)
      }

      guard let parent = web.superview,
        let frames = body["frames"] as? [[String: Any]], frames.count <= 32,
        JSONSerialization.isValidJSONObject(frames),
        let data = try? JSONSerialization.data(withJSONObject: frames), data.count <= 16384,
        let surfaces = try? JSONDecoder().decode([GlassSurface].self, from: data),
        surfaces.allSatisfy(\.valid)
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
      for view in views { view.removeFromSuperview() }
      views.removeAll()
    }

    private func display(
      _ surfaces: [GlassSurface], in viewport: GlassViewport, web: WKWebView, parent: NSView
    ) {
      while views.count > surfaces.count { views.removeLast().removeFromSuperview() }
      for (index, surface) in surfaces.enumerated() {
        let action = surface.title != nil
        if index == views.count || (views[index] is ActionGlass) != action {
          if index < views.count { views.remove(at: index).removeFromSuperview() }
          if action {
            let button = ActionGlass(frame: .zero)
            button.setAccessibilityElement(false)
            button.setAccessibilityHidden(true)
            button.setAccessibilityChildren([])
            parent.addSubview(button, positioned: .above, relativeTo: web)
            views.insert(button, at: index)
          } else {
            let glass = NSGlassEffectView()
            backdrop.addSubview(glass)
            views.insert(glass, at: index)
          }
        }
        let rect = viewport.rect(surface.frame)
        if let button = views[index] as? ActionGlass {
          button.appearance = backdrop.appearance
          button.frame = backdrop.convert(rect, to: parent)
          button.update(surface)
        } else if let glass = views[index] as? NSGlassEffectView {
          glass.frame = rect
          glass.cornerRadius = surface.radius * viewport.scale
        }
      }
    }
  }
#endif
