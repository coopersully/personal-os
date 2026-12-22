import AppKit
import WebKit

enum WindowCommandPolicy {
  static let destinations = ["Today", "Calendar", "Tasks", "Mail", "Finances"]

  static func enabled(_ command: String, flags: [String: Bool]) -> Bool {
    guard flags["ready"] == true else { return false }
    switch command {
    case "rail", "sidebar", "chat", "find", "compose", "automations":
      return flags[command] == true
    case "task", "event", "reminder": return true
    default: return destinations.contains { $0.lowercased() == command }
    }
  }

  /// The page canvas (`role.canvas` in the design tokens), so the title bar continues the page.
  static let canvas = NSColor(name: nil) { appearance in
    appearance.bestMatch(from: [.darkAqua, .aqua]) == .darkAqua
      ? NSColor(srgbRed: 0x18 / 255, green: 0x18 / 255, blue: 0x1b / 255, alpha: 1)
      : NSColor(srgbRed: 0xfa / 255, green: 0xf9 / 255, blue: 0xf7 / 255, alpha: 1)
  }

  static func delivered(_ result: Result<Any, Error>) -> Bool {
    guard case .success(let value) = result else { return false }
    return value as? Bool == true
  }
}

#if compiler(>=6.2)
  private final class PaneButton: NSButton {
    override func acceptsFirstMouse(for event: NSEvent?) -> Bool { true }
  }

  // The web view owns the route and pane preferences. Only availability and
  // presentation flags cross into AppKit, never the selected record or draft.
  @available(macOS 26, *)
  @MainActor final class WindowCommands: NSObject, NSMenuItemValidation {
    private weak var web: WKWebView?
    private let leading = NSTitlebarAccessoryViewController()
    private let trailing = NSTitlebarAccessoryViewController()
    private var buttons: [String: NSButton] = [:]
    private var items: [String: NSMenuItem] = [:]
    private var state: [String: Bool] = [:]

    init?(web: WKWebView) {
      guard let window = web.window, let menu = NSApp.mainMenu,
        let grid = glassIcon("Grid", directory: "actions", size: 17),
        let panel = glassIcon("PanelLeft", directory: "actions", size: 17),
        let automations = glassIcon("Sparkles", directory: "actions", size: 17),
        let search = glassIcon("Search", directory: "actions", size: 17),
        let chat = glassIcon("ChatRound", directory: "actions", size: 17)
      else { return nil }
      self.web = web
      super.init()
      window.titlebarSeparatorStyle = .none
      window.backgroundColor = WindowCommandPolicy.canvas
      for (accessory, edge) in [
        (leading, NSLayoutConstraint.Attribute.leading), (trailing, .trailing),
      ] {
        accessory.layoutAttribute = edge
        accessory.view = NSView(frame: NSRect(x: 0, y: 0, width: 36, height: 28))
        window.addTitlebarAccessoryViewController(accessory)
      }
      addButton("rail", image: grid, to: leading, x: 0)
      addButton("sidebar", image: panel, to: leading, x: 32)
      addButton("automations", image: automations, to: trailing, x: 0)
      buttons["automations"]?.toolTip = "Workspace Automations"
      buttons["automations"]?.setAccessibilityLabel("Workspace Automations")
      addButton("find", image: search, to: trailing, x: 0)
      buttons["find"]?.toolTip = "Search nohmi (⌘F)"
      buttons["find"]?.setAccessibilityLabel("Search nohmi")
      addButton("chat", image: chat, to: trailing, x: 32)
      installMenuItems(menu)
      for name in [NSWindow.didBecomeKeyNotification, NSWindow.didChangeOcclusionStateNotification]
      {
        NotificationCenter.default.addObserver(
          self, selector: #selector(resumeWindow), name: name, object: window)
      }
      NotificationCenter.default.addObserver(
        self, selector: #selector(resumeWindow), name: NSApplication.didBecomeActiveNotification,
        object: NSApp)
    }

    // WebKit can suspend requestAnimationFrame without changing document.visibilityState.
    @objc private func resumeWindow() {
      guard let web, let window = web.window, window.occlusionState.contains(.visible),
        let url = web.url, GlassOrigin.allows(url)
      else { return }
      web.needsDisplay = true
      web.evaluateJavaScript("window.dispatchEvent(new Event('nohmi-window-visible'))")
    }

    private func addButton(
      _ command: String, image: NSImage, to accessory: NSTitlebarAccessoryViewController, x: CGFloat
    ) {
      let button = PaneButton(image: image, target: self, action: #selector(performCommand))
      button.identifier = NSUserInterfaceItemIdentifier(command)
      button.isBordered = false
      button.bezelStyle = .accessoryBarAction
      button.frame = NSRect(x: x, y: (accessory.view.bounds.height - 28) / 2, width: 32, height: 28)
      button.autoresizingMask = [.minYMargin, .maxYMargin]
      accessory.view.addSubview(button)
      buttons[command] = button
    }

    private func installMenuItems(_ main: NSMenu) {
      func menu(_ name: String, after previous: String) -> NSMenu {
        if let existing = main.item(withTitle: name)?.submenu { return existing }
        let index = max(1, main.indexOfItem(withTitle: previous) + 1)
        let parent = main.insertItem(
          withTitle: name, action: nil, keyEquivalent: "", at: min(index, main.numberOfItems))
        let submenu = NSMenu(title: name)
        parent.submenu = submenu
        return submenu
      }
      func add(
        _ command: String, _ title: String, to menu: NSMenu, key: String,
        modifiers: NSEvent.ModifierFlags = .command, at index: Int? = nil
      ) {
        let item = menu.insertItem(
          withTitle: title, action: #selector(performCommand), keyEquivalent: key,
          at: index ?? menu.numberOfItems)
        item.identifier = NSUserInterfaceItemIdentifier(command)
        item.target = self
        item.keyEquivalentModifierMask = modifiers
        items[command] = item
      }
      let file = menu("File", after: "")
      if !file.items.isEmpty { file.insertItem(.separator(), at: 0) }
      add("task", "New Task…", to: file, key: "n", at: 0)
      add("event", "New Event…", to: file, key: "n", modifiers: [.command, .option], at: 1)
      add("reminder", "New Reminder…", to: file, key: "k", at: 2)
      add("compose", "New Mail Message…", to: file, key: "n", modifiers: [.command, .shift], at: 3)
      let edit = menu("Edit", after: "File")
      if !edit.items.isEmpty { edit.addItem(.separator()) }
      add("find", "Search nohmi…", to: edit, key: "f")
      let view = menu("View", after: "Edit")
      if !view.items.isEmpty { view.insertItem(.separator(), at: 0) }
      add("rail", "Workspace Rail", to: view, key: "s", modifiers: [.command, .option], at: 0)
      add("sidebar", "Sidebar", to: view, key: "s", modifiers: [.command, .control], at: 1)
      add("chat", "Agent Chat", to: view, key: "a", modifiers: [.command, .option], at: 2)
      let go = menu("Go", after: "View")
      for (index, destination) in WindowCommandPolicy.destinations
        .enumerated()
      {
        add(destination.lowercased(), destination, to: go, key: String(index + 1))
      }
    }

    func update(_ flags: [String: Bool]) {
      state = flags
      let sidebar = flags["sidebar"] == true
      leading.view.setFrameSize(NSSize(width: sidebar ? 68 : 36, height: leading.view.frame.height))
      leading.isHidden = flags["rail"] != true
      let chat = flags["chat"] == true
      let showAutomations = flags["automations"] == true
      let offset: CGFloat = showAutomations ? 32 : 0
      buttons["automations"]?.isHidden = !showAutomations
      buttons["automations"]?.isEnabled = enabled("automations")
      buttons["find"]?.frame.origin.x = offset
      buttons["chat"]?.frame.origin.x = offset + 32
      trailing.view.setFrameSize(
        NSSize(width: (chat ? 68 : 36) + offset, height: trailing.view.frame.height))
      trailing.isHidden = !chat && !showAutomations && flags["find"] != true
      buttons["chat"]?.isHidden = !chat
      buttons["sidebar"]?.isHidden = !sidebar
      for (command, noun) in [
        ("rail", "Workspace Rail"), ("sidebar", "Sidebar"), ("chat", "Agent Chat"),
      ] {
        let title = (flags[command + "Open"] == true ? "Hide " : "Show ") + noun
        buttons[command]?.toolTip = title
        buttons[command]?.setAccessibilityLabel(title)
        items[command]?.title = title
      }
      for (command, item) in items {
        item.isEnabled = enabled(command)
        buttons[command]?.isEnabled = item.isEnabled
      }
    }

    private func enabled(_ command: String) -> Bool {
      WindowCommandPolicy.enabled(command, flags: state)
    }

    @objc func validateMenuItem(_ item: NSMenuItem) -> Bool {
      web?.window?.isKeyWindow == true && enabled(item.identifier?.rawValue ?? "")
    }

    @objc private func performCommand(_ sender: AnyObject) {
      guard
        let command = (sender as? NSMenuItem)?.identifier?.rawValue
          ?? (sender as? NSButton)?.identifier?.rawValue,
        enabled(command), let web, let window = web.window, let url = web.url,
        GlassOrigin.allows(url)
      else { return }
      // An accessory click can arrive before the receiving window becomes key.
      // Only a button installed on this window may activate it.
      if let button = sender as? PaneButton {
        guard button === buttons[command], button.window === window,
          window.attachedSheet == nil
        else { return }
        if !window.isKeyWindow {
          NSApp.activate()
          window.makeKeyAndOrderFront(button)
        }
      } else if !window.isKeyWindow {
        return
      }
      web.callAsyncJavaScript(
        "return !window.dispatchEvent(new CustomEvent('nohmi-command', {detail: command, cancelable: true}))",
        arguments: ["command": command], in: nil, in: .page
      ) { [weak web] result in
        // Never replay a command that may have reached the old page. Ask the
        // active shell to restore web controls until it has a fresh handshake.
        guard !WindowCommandPolicy.delivered(result), let web, web.url == url else { return }
        web.evaluateJavaScript("window.dispatchEvent(new Event('nohmi-command-failed'))")
      }
    }
  }
#endif
