import AppKit
import SwiftUI
import WidgetKit

@main struct PreviewMac {
  @MainActor static func main() {
    _ = NSApplication.shared
    NSTimeZone.default = pvZone
    let dir = URL(fileURLWithPath: CommandLine.arguments[1])
    func item(_ t: String, _ h: Double) -> WorkItem { WorkItem(id: t, title: t, dueAt: ago(-h), status: "open", completedAt: nil) }
    var s = NativeSnapshot(schemaVersion: 1, serverUrl: "https://x.example", accountId: "a", generatedAt: ago(0.05), timeZone: "America/New_York",
      tasks: [item("Renew passport", -30), item("Bring printed mocks", 1), item("File receipts", 3), item("Pay rent", 4), item("Book flights", 5), item("Water plants", 6)],
      reminders: [item("Call mom", 8)], events: [], financeSummary: nil, stale: false)
    var day = pvDay(); day.next?.id = "e|2027-01-13T15:30:00Z"
    s.calendarToday = day
    s.todayGlance = LenientTodayGlance(pvGlance(rows: 3))
    let c = WorkspaceConfiguration()
    (c.tasks, c.reminders, c.calendar, c.finances) = (true, true, true, false)
    let e = TodayEntry(date: pvNow, snapshot: s, configuration: c)
    let none = TodayEntry(date: pvNow, snapshot: nil, configuration: c)
    func f(_ v: some View, _ family: WidgetFamily) -> some View { v.environment(\.pvFamily, family) }
    write("mac", [
      Shot("glance M", pvM, f(GlanceView(entry: e), .systemMedium)),
      Shot("cal M", pvM, f(CalendarNowView(entry: .init(date: pvNow, snapshot: s)), .systemMedium)),
      Shot("tasks M", pvM, f(WorkTodayView(entry: e), .systemMedium)),
      Shot("glance L", pvL, f(GlanceView(entry: e), .systemLarge)),
      Shot("tasks L", pvL, f(WorkTodayView(entry: e), .systemLarge)),
      Shot("tasks S", pvS, f(WorkTodayView(entry: e), .systemSmall)),
      Shot("cal S", pvS, f(CalendarNowView(entry: .init(date: pvNow, snapshot: s)), .systemSmall)),
      Shot("out", pvS, f(WorkTodayView(entry: none), .systemSmall)),
    ], to: dir)
  }
}

struct PvFamily: EnvironmentKey { static let defaultValue = WidgetFamily.systemSmall }
extension EnvironmentValues { var pvFamily: WidgetFamily { get { self[PvFamily.self] } set { self[PvFamily.self] = newValue } } }
