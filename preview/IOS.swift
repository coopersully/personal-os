import SwiftUI
import WidgetKit
import UIKit

@main struct PreviewApp: App {
  var body: some Scene { WindowGroup { Text("rendering").task { await run() } } }
  @MainActor func run() async {
    NSTimeZone.default = pvZone
    let dir = FileManager.default.urls(for: .documentDirectory, in: .userDomainMask)[0]
    write("decS", decShots([.systemSmall]), to: dir)
    write("decM", decShots([.systemMedium]), to: dir)
    write("decL", Array(decShots([.systemLarge]).prefix(5)), to: dir)
    write("decL2", Array(decShots([.systemLarge]).suffix(5)), to: dir)
    write("decSE", [Shot("SE M", CGSize(width: 321, height: 148), dec(pvDec, .systemMedium)), Shot("SE one", CGSize(width: 321, height: 148), dec(pvDecOne(), .systemMedium)), Shot("SE S", CGSize(width: 148, height: 148), dec(pvDecOne()))], to: dir)
    let rect = CGSize(width: 172, height: 76), circ = CGSize(width: 76, height: 76), line = CGSize(width: 240, height: 24)
    func three(_ name: String, _ make: (WidgetFamily) -> AnyView) -> [Shot] {
      [Shot(name + " rect", rect, make(.accessoryRectangular)), Shot(name + " c", circ, make(.accessoryCircular)), Shot(name + " line", line, make(.accessoryInline))]
    }
    func dl(_ d: OpenDecisions, _ f: WidgetFamily, stale: Bool = false) -> AnyView { AnyView(DecisionsLock(entry: .init(date: pvNow, read: .ready(d, stale: stale), isPreview: true), family: f)) }
    var l3: [Shot] = three("decisions") { dl(pvDec, $0) } + three("one") { dl(pvDecOne(), $0) }
    l3 += three("clear") { dl(pvQuiet(), $0) } + three("unread") { dl(pvQuiet("failed"), $0) }
    l3 += three("stale") { dl(pvDec, $0, stale: true) }
    write("declock", l3, to: dir)
    try! "done".write(to: dir.appendingPathComponent("done"), atomically: true, encoding: .utf8)
  }
}
