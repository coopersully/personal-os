import SwiftUI
import WidgetKit
import UIKit

@main struct PreviewApp: App {
  var body: some Scene { WindowGroup { Text("rendering").task { await run() } } }
  @MainActor func run() async {
    NSTimeZone.default = pvZone
    let dir = FileManager.default.urls(for: .documentDirectory, in: .userDomainMask)[0]
    write("shared", sharedShots(), to: dir)
    func today(_ f: WidgetFamily, _ g: TodayGlance = pvGlance(), date: Date = pvNow, stale: Bool = false, gen: String? = nil) -> TodayHome {
      TodayHome(entry: .init(date: date, state: .ready(g, stale: stale), titlesAtLoad: false, generation: gen, calendar: pvDay()), family: f)
    }
    func cal(_ f: WidgetFamily, _ d: CalendarNow = pvDay(), date: Date = pvNow, stale: Bool = false, kind: CalendarWidgetKind = .next) -> CalendarHomeView {
      CalendarHomeView(entry: .init(date: date, state: .ready(d, stale: stale)), kind: kind, family: f)
    }
    func list(_ open: Int, _ done: Int?) -> TodayChecklistSnapshot {
      let t = ["Renew passport", "Bring printed mocks", "Call mom", "File receipts", "Water plants", "Pay rent", "Book flights", "Gym"]
      return .init(version: 1, generatedAt: ago(0.1), items: (0..<open).map { .init(id: "\($0)", kind: .task, title: t[$0 % 8], dueAt: ago($0 == 0 ? 40 : -Double($0))) }, finishedToday: done)
    }
    func tasks(_ f: WidgetFamily, _ open: Int, _ done: Int?, live: Bool = true) -> TodayChecklistHome {
      TodayChecklistHome(entry: .init(date: pvNow, state: .ready(list(open, done), interactive: live)), family: f)
    }
    var free = pvDay(); free.next = pvEvent("Dinner with Maya", "23:00", "23:59"); free.later = []
    var over = pvDay(); over.next = nil; over.later = []
    let evening = parseDate("2027-01-14T02:00:00Z")!
    let live = Date()
    var plain = pvGlance(); plain.day = nil
    var night = pvGlance(evening, rows: 0); night.nextEvent = nil; night.eventsLeft = 0
    write("ios", [
      Shot("today", pvS, today(.systemSmall)), Shot("today M", pvM, today(.systemMedium)),
      Shot("today plain words M", pvM, today(.systemMedium, plain)),
      Shot("today clear M", pvM, today(.systemMedium, pvGlance(rows: 0))),
      Shot("today clear", pvS, today(.systemSmall, pvGlance(rows: 0))),
      Shot("today night", pvS, today(.systemSmall, night, date: evening)),
      Shot("today locked", pvS, today(.systemSmall).redacted(reason: .privacy)),
      Shot("today stale", pvS, today(.systemSmall, stale: true)),
      Shot("today signed out", pvS, TodayHome(entry: .init(date: pvNow, state: .signedOut), family: .systemSmall)),
      Shot("today decision M", pvM, today(.systemMedium, pvGlance(live, decision: true), date: live, gen: "x")),
      Shot("today tinted M", pvM, tinted(today(.systemMedium))),
      Shot("cal", pvS, cal(.systemSmall)), Shot("cal M", pvM, cal(.systemMedium)),
      Shot("cal free", pvS, cal(.systemSmall, free, date: parseDate("2027-01-13T14:50:00Z")!)),
      Shot("cal none", pvS, cal(.systemSmall, over)), Shot("cal none M", pvM, cal(.systemMedium, over)),
      Shot("cal stale", pvS, cal(.systemSmall, stale: true)),
      Shot("cal tinted", pvS, tinted(cal(.systemSmall))),
      Shot("tasks", pvS, tasks(.systemSmall, 3, 4)), Shot("tasks M", pvM, tasks(.systemMedium, 3, 4)),
      Shot("tasks one M", pvM, tasks(.systemMedium, 1, 2)),
      Shot("tasks done", pvS, tasks(.systemSmall, 0, 7)), Shot("tasks clear", pvS, tasks(.systemSmall, 0, nil)),
      Shot("tasks done M", pvM, tasks(.systemMedium, 0, 7)), Shot("tasks many", pvS, tasks(.systemSmall, 8, 12)),
      Shot("tasks locked", pvS, tasks(.systemSmall, 3, 4).redacted(reason: .privacy)),
      Shot("tasks count", pvS, TodayChecklistHome(entry: .init(date: pvNow, state: .count(5)), family: .systemSmall)),
      Shot("tasks tinted", pvS, tinted(tasks(.systemSmall, 3, 4))),
      Shot("today SE M", CGSize(width: 321, height: 148), today(.systemMedium)),
      Shot("tasks SE M", CGSize(width: 321, height: 148), tasks(.systemMedium, 3, 4)),
    ], to: dir)
    let sml: [WidgetFamily] = [.systemSmall, .systemMedium, .systemLarge]
    write("pages", pageShots(sml), to: dir)
    write("moneymail", moneyMailShots(sml), to: dir)
    write("edges", edgeShots(), to: dir)
    var ds: [Shot] = eachSize("today", sml) { AnyView(today($0)) }
    ds += eachSize("next", sml) { AnyView(cal($0)) }
    ds += eachSize("now", sml) { AnyView(cal($0, kind: .now)) }
    ds += eachSize("tasks", sml) { AnyView(tasks($0, 8, 3)) }
    ds.append(Shot("tasks 2 L", pvL, tasks(.systemLarge, 2, 5)))
    ds.append(Shot("now none L", pvL, cal(.systemLarge, over, kind: .now)))
    ds.append(Shot("next free L", pvL, cal(.systemLarge, free)))
    ds.append(Shot("today clear L", pvL, today(.systemLarge, pvGlance(rows: 0))))
    ds.append(Shot("tasks done L", pvL, tasks(.systemLarge, 0, 7)))
    ds.append(Shot("now stale L", pvL, cal(.systemLarge, stale: true, kind: .now)))
    write("daysizes", ds, to: dir)
    let rect = CGSize(width: 172, height: 76), circ = CGSize(width: 76, height: 76)
    let money = FinanceEntry(date: pvNow, display: .ready(FinanceProvider.sample(now: pvNow), fromCache: false))
    let oldMoney = FinanceEntry(date: pvNow, display: .ready(FinanceProvider.sample(now: pvNow), fromCache: true))
    let mail = MailNeedsYouEntry(date: pvNow, state: .ready(needs(pvPeople), stale: false))
    let quiet = MailNeedsYouEntry(date: pvNow, state: .ready(needs([]), stale: false))
    let check = TodayChecklistEntry(date: pvNow, state: .ready(list(3, 4), interactive: true))
    let day = TodayEntry(date: pvNow, state: .ready(pvGlance(), stale: false), titlesAtLoad: true, calendar: pvDay())
    write("lock", [
      Shot("calendar", rect, CalendarRectangularView(entry: .init(date: pvNow, state: .ready(pvDay(), stale: false)))),
      Shot("calendar old", rect, CalendarRectangularView(entry: .init(date: pvNow, state: .ready(pvDay(), stale: true)))),
      Shot("verdict", rect, FinanceVerdictRectangular(entry: money)),
      Shot("verdict old", rect, FinanceVerdictRectangular(entry: oldMoney)),
      Shot("bill", rect, FinanceNextBillRectangular(entry: money)),
      Shot("mail", rect, MailNeedsYouRectangular(entry: mail)), Shot("mail none", rect, MailNeedsYouRectangular(entry: quiet)),
      Shot("today", rect, TodayRectangular(entry: day)),
      Shot("day", circ, TodayCircular(entry: day)), Shot("tasks", circ, TodayChecklistCircular(entry: check)),
      Shot("mail c", circ, MailNeedsYouCircular(entry: mail)), Shot("mail none c", circ, MailNeedsYouCircular(entry: quiet)),
      Shot("goal", circ, FinanceGoalCircular(entry: money)), Shot("ok", circ, FinanceVerdictCircular(entry: money)),
    ], to: dir)
    let hab = HabitsEntry(date: pvNow, read: .ready(.sample(now: pvNow), stale: false), isPreview: true)
    let rec = RecentNotesEntry(date: pvNow, read: .ready(.sample(now: pvNow), stale: false), isPreview: true)
    let one = OneNoteEntry(date: pvNow, read: .ready(.sample(now: pvNow), stale: false), isPreview: true)
    let wait = MailWaitingOnEntry(date: pvNow, state: .ready(needs(pvPeople), stale: false))
    let ce = CalendarEntry(date: pvNow, state: .ready(pvDay(), stale: false))
    write("dec", decShots([.systemSmall, .systemMedium, .systemLarge]), to: dir)
    let line = CGSize(width: 240, height: 24)
    func three(_ name: String, _ make: (WidgetFamily) -> AnyView) -> [Shot] {
      [Shot(name + " rect", rect, make(.accessoryRectangular)), Shot(name + " c", circ, make(.accessoryCircular)), Shot(name + " line", line, make(.accessoryInline))]
    }
    var l2: [Shot] = []
    l2 += three("habits") { AnyView(HabitsLock(entry: hab, family: $0)) }
    l2 += three("tasks") { f in AnyView(Group { if f == .accessoryCircular { TodayChecklistCircular(entry: check) } else { TodayChecklistLock(entry: check, family: f) } }) }
    l2 += three("recent notes") { AnyView(RecentNotesLock(entry: rec, family: $0)) }
    l2 += three("one note") { AnyView(OneNoteLock(entry: one, family: $0)) }
    l2 += three("waiting") { AnyView(MailWaitingOnLock(entry: wait, family: $0)) }
    l2 += three("waiting locked") { AnyView(MailWaitingOnLock(entry: wait, family: $0).redacted(reason: .privacy)) }
    l2 += three("cal next") { f in AnyView(Group { if f == .accessoryCircular { CalendarNextCircle(entry: ce) } else if f == .accessoryInline { CalendarInlineView(entry: ce) } else { CalendarRectangularView(entry: ce) } }) }
    l2 += three("cal now") { AnyView(CalendarNowLock(entry: ce, family: $0)) }
    l2 += three("left") { AnyView(FinanceLeftToSpendLock(entry: money, family: $0)) }
    l2 += three("left old") { AnyView(FinanceLeftToSpendLock(entry: oldMoney, family: $0)) }
    l2 += three("all") { AnyView(WorkspacesLock(glance: pvWorkGlance(), stale: false, now: pvNow, family: $0)) }
    l2 += three("all clear") { AnyView(WorkspacesLock(glance: pvWorkGlance(clear: true), stale: false, now: pvNow, family: $0)) }
    l2 += three("habits failed") { AnyView(HabitsLock(entry: .init(date: pvNow, read: .failed(.signedOut)), family: $0)) }
    func dl(_ d: OpenDecisions, _ f: WidgetFamily, stale: Bool = false) -> AnyView { AnyView(DecisionsLock(entry: .init(date: pvNow, read: .ready(d, stale: stale), isPreview: true), family: f)) }
    var l3: [Shot] = three("decisions") { dl(pvDec, $0) } + three("one") { dl(pvDecOne(), $0) }
    l3 += three("clear") { dl(pvQuiet(), $0) } + three("unread") { dl(pvQuiet("failed"), $0) }
    l3 += three("stale") { dl(pvDec, $0, stale: true) }
    write("declock", l3, to: dir)
    write("lock2", l2, to: dir)
    try! "done".write(to: dir.appendingPathComponent("done"), atomically: true, encoding: .utf8)
  }
}
