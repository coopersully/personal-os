import AppKit
import SwiftUI
import WidgetKit

@main struct PreviewMac {
  @MainActor static func main() {
    _ = NSApplication.shared
    NSTimeZone.default = pvZone
    let dir = URL(fileURLWithPath: CommandLine.arguments[1])
    write("macdec", decShots([.systemExtraLarge]), to: dir)
  }
}

struct PvFamily: EnvironmentKey { static let defaultValue = WidgetFamily.systemSmall }
extension EnvironmentValues { var pvFamily: WidgetFamily { get { self[PvFamily.self] } set { self[PvFamily.self] = newValue } } }
