import AppKit

// A single underlay keeps keyboard focus, IME composition, pointer handling and
// VoiceOver in the original controls. Only geometry crosses the layout bridge.
@available(macOS 26, *)
final class DesktopGlass: NSView {
  override var isFlipped: Bool { true }
  override func hitTest(_ point: NSPoint) -> NSView? { nil }
  private var plates: [NSGlassEffectView] = []

  static func present(_ request: [String: Any]) -> [String: Any] {
    guard let address = (request["windowAddress"] as? NSNumber)?.uint64Value,
      let window = NSApp.windows.first(where: {
        UInt64(UInt(bitPattern: Unmanaged.passUnretained($0).toOpaque())) == address
      }), let root = window.contentView, let layout = request["layout"] as? [String: Any]
    else { return ["ok": true, "available": false] }

    if let items = layout["menu"] as? [String] {
      let choice = GlassMenu()
      return ["ok": true, "available": true, "index": choice.open(items, layout, in: root)]
    }
    let host = root.subviews.compactMap { $0 as? DesktopGlass }.first ?? DesktopGlass()
    if host.superview == nil {
      host.frame = root.bounds
      host.autoresizingMask = [.width, .height]
      root.addSubview(host, positioned: .below, relativeTo: nil)
    }
    host.appearance = NSAppearance(named: layout["dark"] as? Bool == true ? .darkAqua : .aqua)
    window.backgroundColor = host.appearance?.name == .darkAqua ? .black : .white
    let enabled = !NSWorkspace.shared.accessibilityDisplayShouldReduceTransparency
    host.update(enabled ? layout["frames"] as? [[Double]] ?? [] : [])
    return ["ok": true, "available": enabled]
  }

  func update(_ frames: [[Double]]) {
    let visible = frames.prefix(64).filter {
      $0.count == 6 && $0.allSatisfy { $0.isFinite && abs($0) < 32768 }
        && $0[2] > 0 && $0[3] > 0
    }
    while plates.count > visible.count { plates.removeLast().removeFromSuperview() }
    for (index, box) in visible.enumerated() {
      if index == plates.count {
        let plate = NSGlassEffectView()
        plate.setAccessibilityElement(false)
        addSubview(plate)
        plates.append(plate)
      }
      let plate = plates[index]
      plate.frame = NSRect(x: box[0], y: box[1], width: box[2], height: box[3])
      plate.cornerRadius = max(0, min(box[4], min(box[2], box[3]) / 2))
      plate.tintColor = box[5] == 1 ? .controlAccentColor : nil
    }
  }
}

private final class GlassMenu: NSObject {
  private var selected = -1
  @objc private func choose(_ item: NSMenuItem) { selected = item.tag }

  func open(_ labels: [String], _ layout: [String: Any], in view: NSView) -> Int {
    let menu = NSMenu()
    for (index, label) in labels.prefix(24).enumerated() {
      let item = menu.addItem(withTitle: String(label.prefix(80)), action: #selector(choose), keyEquivalent: "")
      item.target = self
      item.tag = index
      item.state = index == layout["selected"] as? Int ? .on : .off
    }
    let y = layout["y"] as? Double ?? 0
    let point = NSPoint(x: layout["x"] as? Double ?? 0, y: view.isFlipped ? y : view.bounds.height - y)
    menu.popUp(positioning: nil, at: point, in: view)
    return selected
  }
}
