import SwiftUI
import WidgetKit
#if os(iOS)
import UIKit
#endif

/// ImageRenderer can't draw a real Link, so previews show only its label.
struct Link<L: View>: View {
  let label: L
  init(destination: URL, @ViewBuilder label: () -> L) { self.label = label() }
  var body: some View { label }
}
let pvNow = parseDate("2027-01-13T14:48:00Z")!
let pvZone = TimeZone(identifier: "America/New_York")!
let pvS = CGSize(width: 170, height: 170), pvM = CGSize(width: 364, height: 170)
let pvL = CGSize(width: 364, height: 382), pvX = CGSize(width: 748, height: 382)
func ago(_ hours: Double, _ from: Date = pvNow) -> String {
  ISO8601DateFormatter().string(from: from.addingTimeInterval(-hours * 3600))
}
struct Shot: Identifiable {
  let id: String
  let size: CGSize
  let view: AnyView
  init(_ id: String, _ size: CGSize, _ view: some View) {
    self.id = id; self.size = size
    self.view = AnyView(view)
  }
}
struct Cell: View {
  let shot: Shot
  var body: some View {
    VStack(alignment: .leading, spacing: 4) {
      Text(shot.id).font(.system(size: 9)).foregroundStyle(.black)
      shot.view.environment(\.widgetDrawsOwnSky, true)
        .frame(width: shot.size.width, height: shot.size.height)
        .background(shot.size.height < 100 ? Color(hex: 0x31416e) : .clear)
        .clipShape(RoundedRectangle(cornerRadius: shot.size.height < 100 ? 0 : 26))
        .foregroundStyle(shot.size.height < 100 ? .white : .black)
    }
  }
}
struct Sheet: View {
  let shots: [Shot]
  var rows: [[Shot]] {
    var out: [[Shot]] = [[]]; var w = 0.0
    for s in shots {
      if w + s.size.width + 14 > 1160 { out.append([]); w = 0 }
      out[out.count - 1].append(s); w += s.size.width + 14
    }
    return out
  }
  var body: some View {
    VStack(alignment: .leading, spacing: 12) {
      ForEach(Array(rows.enumerated()), id: \.offset) { _, row in
        HStack(alignment: .top, spacing: 14) { ForEach(row) { Cell(shot: $0) } }
      }
    }.padding(14).frame(width: 1190, alignment: .leading).background(Color(hex: 0xe7e3da))
  }
}
@MainActor func write(_ name: String, _ shots: [Shot], to dir: URL) {
  let r = ImageRenderer(content: Sheet(shots: shots))
  r.scale = 2
  #if os(iOS)
  let data = r.uiImage?.pngData()
  #else
  let data = r.nsImage?.tiffRepresentation.flatMap { NSBitmapImageRep(data: $0) }?
    .representation(using: .png, properties: [:])
  #endif
  try! data!.write(to: dir.appendingPathComponent(name + ".png"))
}

func needs(_ people: [(String, String, String, Double)], total: Int? = nil) -> MailGlance {
  MailGlance(
    version: 1, accounts: [],
    needsReply: people.map {
      .init(threadId: $0.0, accountId: "", from: .init(name: $0.0, address: $0.1), subject: $0.2,
        waitingSince: ago($0.3), reason: nil, draftReady: false)
    },
    waitingOn: people.map {
      .init(threadId: $0.0, accountId: "", person: .init(name: $0.0, address: $0.1), subject: $0.2,
        since: ago($0.3 + 24))
    },
    nextNewSender: .init(threadId: "n", name: "Priya Shah", address: "priya@studio.example",
      subject: "Intro from Maya", receivedAt: ago(1)),
    counts: .init(needReply: total ?? people.count, waiting: people.count, newSenders: 1, handledToday: 45),
    checkedAt: ago(0.1), generatedAt: ago(0.1))
}
let pvPeople = [
  ("Dana Kim", "dana@a.example", "Confirm the lease renewal", 72.0),
  ("Rosa Tran", "rosa@b.example", "Which day for the walkthrough?", 26.0),
  ("Mom", "mom@c.example", "Photos from New Year\u{2019}s", 3.0),
]
@MainActor func fin(_ kind: FinanceWidgetKind, _ family: WidgetFamily, cache: Bool = false,
  _ change: (inout FinanceGlance) -> Void = { _ in }) -> FinanceWidgetContent {
  var g = FinanceProvider.sample(now: pvNow)
  change(&g)
  return FinanceWidgetContent(
    entry: FinanceEntry(date: pvNow, display: .ready(g, fromCache: cache), timeZone: .current),
    kind: kind, family: family)
}
let pvTint = Color(hex: 0x555b66)
@MainActor func tinted(_ v: some View) -> some View {
  v.environment(\.widgetRenderingMode, .accented).environment(\.widgetDrawsOwnSky, false).background(pvTint)
}
@MainActor func sharedShots() -> [Shot] {
  let q = FinanceNeedsYouProvider.sample
  let answer = FinanceAnswer(identity: "", reviewId: "", revision: "1", summary: "Corner Market is groceries", until: pvNow)
  let mail = needs(pvPeople)
  let sent = MailScreenAnswer(identity: "", address: "a@b.example", name: "Pat", decision: .allowed, answeredAt: pvNow)
  func m(_ g: MailGlance, _ f: WidgetFamily, stale: Bool = false) -> some View {
    MailNeedsYouContent(state: .ready(g, stale: stale), now: pvNow, family: f)
  }
  return [
    Shot("verdict", pvS, fin(.verdict, .systemSmall)),
    Shot("verdict tight", pvS, fin(.verdict, .systemSmall) { $0.state = .headsUp; $0.reason = "Rent lands before payday"; $0.leftToSpend?.amountCents = -4000 }),
    Shot("verdict can't tell", pvS, fin(.verdict, .systemSmall) { $0.state = .cantTell; $0.reason = "SoFi hasn\u{2019}t synced since Monday" }),
    Shot("verdict locked", pvS, fin(.verdict, .systemSmall).redacted(reason: .privacy)),
    Shot("verdict old", pvS, fin(.verdict, .systemSmall, cache: true)),
    Shot("verdict tinted", pvS, tinted(fin(.verdict, .systemSmall))),
    Shot("left", pvS, fin(.leftToSpend, .systemSmall)),
    Shot("left tanks", pvM, fin(.leftToSpend, .systemMedium)),
    Shot("left tight", pvM, fin(.leftToSpend, .systemMedium) { $0.state = .headsUp; $0.reason = "Dining is almost gone"; $0.categories[1].spentCents = 25000; $0.categories[1].leftCents = -1200 }),
    Shot("next bill", pvS, fin(.nextBill, .systemSmall)),
    Shot("bill short", pvS, fin(.nextBill, .systemSmall) { $0.nextBill?.coveredBeforePayday = false }),
    Shot("goal", pvS, fin(.goal, .systemSmall)),
    Shot("goal locked", pvS, fin(.goal, .systemSmall).redacted(reason: .privacy)),
    Shot("not set up", pvS, fin(.verdict, .systemSmall) { $0.state = .notSetUp }),
    Shot("signed out", pvS, FinanceWidgetContent(entry: .init(date: pvNow, display: .message(FinanceEntry.signedOut)), kind: .verdict, family: .systemSmall)),
    Shot("ask", pvM, FinanceNeedsYouContent(entry: .init(date: pvNow, display: .ready(q)))),
    Shot("ask + undo", pvM, FinanceNeedsYouContent(entry: .init(date: pvNow, display: .ready(q), answer: answer))),
    Shot("ask tinted", pvM, tinted(FinanceNeedsYouContent(entry: .init(date: pvNow, display: .ready(q))))),
    Shot("mail", pvS, m(mail, .systemSmall)),
    Shot("mail M", pvM, m(mail, .systemMedium)),
    Shot("mail M two", pvM, m(needs(Array(pvPeople.prefix(2))), .systemMedium)),
    Shot("mail clear", pvS, m(needs([]), .systemSmall)),
    Shot("mail clear M", pvM, m(needs([]), .systemMedium)),
    Shot("mail locked", pvS, m(mail, .systemSmall).redacted(reason: .privacy)),
    Shot("mail stale", pvS, m(mail, .systemSmall, stale: true)),
    Shot("mail tinted", pvS, tinted(m(mail, .systemSmall))),
    Shot("mail L", pvL, m(mail, .systemLarge)),
    Shot("mail L one", pvL, m(needs([pvPeople[0]]), .systemLarge)),
    Shot("new sender", pvM, MailNewSenderContent(entry: .init(date: pvNow, state: .ready(mail, stale: false)))),
    Shot("new sender undo", pvM, MailNewSenderContent(entry: .init(date: pvNow, state: .ready(mail, stale: false), answer: sent, identity: "x"))),
    Shot("waiting", pvS, MailWaitingOnContent(entry: .init(date: pvNow, state: .ready(mail, stale: false)), family: .systemSmall)),
    Shot("waiting M", pvM, MailWaitingOnContent(entry: .init(date: pvNow, state: .ready(mail, stale: false)), family: .systemMedium)),
  ]
}
func pvEvent(_ id: String, _ from: String, _ to: String, join: Bool = false) -> CalendarNow.Event {
  var e = CalendarNow.Event(id: id, title: id, startsAt: "2027-01-13T\(from):00Z", endsAt: "2027-01-13T\(to):00Z")
  if join { e.joinUrl = "https://meet.example/x" }
  return e
}
func pvDay() -> CalendarNow {
  var t = CalendarNow(
    generatedAt: "2027-01-13T14:45:00Z", timeZone: "America/New_York", date: "2027-01-13",
    next: pvEvent("Design review", "15:30", "16:15", join: true), happeningNow: [],
    later: [pvEvent("Lunch with Maya", "17:30", "18:15"), pvEvent("Standup", "20:00", "20:45")],
    freeBlocks: [.init(startsAt: "2027-01-13T20:45:00Z", endsAt: "2027-01-14T00:00:00Z", minutes: 195)],
    meals: [], overload: nil, nothingLeft: false)
  t.coverage = .init(complete: true, reasons: [])
  return t
}
func pvGlance(_ now: Date = pvNow, rows: Int = 3, decision: Bool = false) -> TodayGlance {
  func row(_ n: Int, _ t: String, _ c: String, _ k: String, _ a: String) -> TodayGlanceItem {
    TodayGlanceItem(id: k == "decision" ? "decision:tasks:11111111-1111-4111-8111-11111111111\(n)" : t, workspace: "tasks", kind: k, recordId: "11111111-1111-4111-8111-11111111111\(n)", title: t, context: c, urgency: "due_today", at: nil, path: k == "decision" ? "/reviews" : "/today", action: a, reason: nil, decisionRevision: k == "decision" ? "1" : nil)
  }
  var items = [row(1, "Renew passport", "Was due Monday", "task", "complete"), row(2, "Bring printed mocks", "10:30", "task", "complete"), row(3, "Call mom", "6:00 PM", "reminder", "complete")]
  if decision { items = [row(4, "Move \u{201C}Budget review\u{201D} to Friday?", "It clashes with the dentist", "decision", "yes_no")] + items }
  return TodayGlance(
    version: 1, verdict: .init(kind: rows == 0 ? .clear : .needsYou, count: rows, lastCheckedAt: ago(0, now)),
    needsYou: Array(items.prefix(rows)), checklist: [],
    nextEvent: .init(recordId: "e", title: "Design review", startsAt: "2027-01-13T15:30:00Z", endsAt: "2027-01-13T16:15:00Z", path: "/calendar"),
    handledCount: 0, sources: [.init(workspace: "tasks", coverage: "covered", checkedAt: nil)], agentConnected: true, timeZone: "America/New_York",
    generatedAt: ago(0.05, now), eventsLeft: 3, day: rows == 0 ? nil : .init(sentence: "Three meetings, then a free evening"))
}

let pvMany = pvPeople + [("Sam Ortiz", "sam@d.example", "Can you review the budget before Thursday?", 5.0), ("Library", "l@e.example", "Your hold is ready", 2.0), ("Ines Roy", "ines@f.example", "Dinner Saturday?", 1.0)]
func pvWorkGlance(clear: Bool = false) -> TodayGlance {
  var g = pvGlance(rows: 3)
  g.sources = ["tasks", "calendar", "mail", "finances"].map { .init(workspace: $0, coverage: "covered", checkedAt: nil) }
  g.needsYou[2].workspace = "mail"; g.needsYou[2].title = "Reply to Dana Kim"
  g.money = .init(text: "$310 left until Jan 22", path: "/finances")
  if clear { g.needsYou = []; g.verdict = .init(kind: .clear, count: 0, lastCheckedAt: ago(0)) }
  return g
}
/// One widget in each size this platform has.
@MainActor func eachSize(_ name: String, _ sizes: [WidgetFamily], _ make: (WidgetFamily) -> AnyView) -> [Shot] {
  sizes.map { f in
    let size = f == .systemSmall ? pvS : f == .systemMedium ? pvM : f == .systemLarge ? pvL : pvX
    return Shot("\(name) \(f)", size, make(f))
  }
}
@MainActor func pageShots(_ sizes: [WidgetFamily]) -> [Shot] {
  let habits = HabitsEntry(date: pvNow, read: .ready(.sample(now: pvNow), stale: false), isPreview: true)
  let notes = RecentNotesEntry(date: pvNow, read: .ready(.sample(now: pvNow), stale: false), isPreview: true)
  let one = OneNoteEntry(date: pvNow, read: .ready(.sample(now: pvNow), stale: false), isPreview: true)
  return eachSize("habits", sizes) { AnyView(HabitsContent(entry: habits, family: $0)) }
    + eachSize("notes", sizes) { AnyView(RecentNotesContent(entry: notes, family: $0)) }
    + eachSize("one", sizes) { AnyView(OneNoteContent(entry: one, family: $0)) }
    + eachSize("all", sizes) { AnyView(WorkspacesContent(glance: pvWorkGlance(), stale: false, now: pvNow, family: $0, bars: [], url: { _ in URL(string: "https://x.example")! })) }
}
@MainActor func moneyMailShots(_ sizes: [WidgetFamily]) -> [Shot] {
  let mail = needs(pvMany, total: 9)
  return eachSize("verdict", sizes) { AnyView(fin(.verdict, $0)) }
    + eachSize("left", sizes) { AnyView(fin(.leftToSpend, $0)) }
    + eachSize("mail", sizes) { AnyView(MailNeedsYouContent(state: .ready(mail, stale: false), now: pvNow, family: $0)) }
    + eachSize("waiting", sizes) { AnyView(MailWaitingOnContent(entry: .init(date: pvNow, state: .ready(mail, stale: false)), family: $0)) }
}
@MainActor func edgeShots() -> [Shot] {
  let habits = HabitWeek.sample(now: pvNow)
  func h(_ r: WidgetRead<HabitWeek>, _ f: WidgetFamily = .systemSmall) -> HabitsContent { HabitsContent(entry: .init(date: pvNow, read: r, isPreview: true), family: f) }
  func n(_ r: WidgetRead<NoteList>, _ f: WidgetFamily = .systemSmall) -> RecentNotesContent { RecentNotesContent(entry: .init(date: pvNow, read: r, isPreview: true), family: f) }
  func o(_ r: WidgetRead<NotePage>, _ f: WidgetFamily = .systemSmall) -> OneNoteContent { OneNoteContent(entry: .init(date: pvNow, read: r, isPreview: true), family: f) }
  func w(_ g: TodayGlance, _ f: WidgetFamily, stale: Bool = false, words: Bool = true) -> WorkspacesContent { WorkspacesContent(glance: g, stale: stale, now: pvNow, family: f, showsWords: words, bars: [], url: { _ in URL(string: "https://x.example")! }) }
  return [
    Shot("habits locked", pvS, h(.ready(habits, stale: false)).redacted(reason: .privacy)),
    Shot("habits stale", pvS, h(.ready(habits, stale: true))),
    Shot("habits none", pvS, h(.ready(HabitWeek(habits: []), stale: false))),
    Shot("habits out", pvS, h(.failed(.signedOut))),
    Shot("habits tinted", pvS, tinted(h(.ready(habits, stale: false)))),
    Shot("habits none M", pvM, h(.ready(HabitWeek(habits: []), stale: false), .systemMedium)),
    Shot("habits tinted M", pvM, tinted(h(.ready(habits, stale: false), .systemMedium))),
    Shot("notes locked M", pvM, n(.ready(.sample(now: pvNow), stale: false), .systemMedium).redacted(reason: .privacy)),
    Shot("notes none", pvS, n(.ready(NoteList(pages: []), stale: false))),
    Shot("notes stale", pvS, n(.ready(.sample(now: pvNow), stale: true))),
    Shot("notes tinted M", pvM, tinted(n(.ready(.sample(now: pvNow), stale: false), .systemMedium))),
    Shot("one locked", pvS, o(.ready(.sample(now: pvNow), stale: false)).redacted(reason: .privacy)),
    Shot("one tinted M", pvM, tinted(o(.ready(.sample(now: pvNow), stale: false), .systemMedium))),
    Shot("one gone", pvS, o(.failed(.notFound))),
    Shot("all clear", pvS, w(pvWorkGlance(clear: true), .systemSmall)),
    Shot("all stale M", pvM, w(pvWorkGlance(), .systemMedium, stale: true)),
    Shot("all tinted M", pvM, tinted(w(pvWorkGlance(), .systemMedium))),
    Shot("all locked", pvS, w(pvWorkGlance(), .systemSmall, words: false).redacted(reason: .privacy)),
    Shot("all locked M", pvM, w(pvWorkGlance(), .systemMedium, words: false).redacted(reason: .privacy)),
    Shot("all stale L", pvL, w(pvWorkGlance(), .systemLarge, stale: true)),
    Shot("verdict L locked", pvL, fin(.verdict, .systemLarge).redacted(reason: .privacy)),
    Shot("left L locked", pvL, fin(.leftToSpend, .systemLarge).redacted(reason: .privacy)),
    Shot("habits L stale", pvL, h(.ready(habits, stale: true), .systemLarge)),
    Shot("verdict L tinted", pvL, tinted(fin(.verdict, .systemLarge))),
    Shot("one L tinted", pvL, tinted(o(.ready(.sample(now: pvNow), stale: false), .systemLarge))),
    Shot("bill M", pvM, fin(.nextBill, .systemMedium)), Shot("goal M", pvM, fin(.goal, .systemMedium)),
    Shot("mail clear L", pvL, MailNeedsYouContent(state: .ready(needs([]), stale: false), now: pvNow, family: .systemLarge)),
    Shot("out L", pvL, h(.failed(.signedOut), .systemLarge)),
  ]
}

let pvDec = OpenDecisions.sample
func pvDecOne(_ n: Int = 1) -> OpenDecisions {
  OpenDecisions(workspaces: [.init(workspace: "tasks", coverage: "covered", count: n, front: .init(id: "a", question: "Do \u{201C}Call the insurance company about the claim\u{201D} on Tuesday at 11:00?", detail: "You have a free hour and it is due Wednesday", path: "/tasks"))])
}
func pvQuiet(_ c: String = "covered") -> OpenDecisions {
  OpenDecisions(workspaces: ["mail", "finances", "calendar", "tasks"].map { .init(workspace: $0, coverage: $0 == "mail" ? c : "covered", count: 0, front: nil) })
}
func pvAt(_ first: String) -> OpenDecisions {
  let w = pvDec.workspaces
  return OpenDecisions(workspaces: w.filter { $0.workspace == first } + w.filter { $0.workspace != first })
}
@MainActor func dec(_ d: OpenDecisions, _ f: WidgetFamily = .systemSmall, stale: Bool = false) -> DecisionsContent {
  DecisionsContent(entry: .init(date: pvNow, read: .ready(d, stale: stale), isPreview: true), family: f)
}
@MainActor func decShots(_ sizes: [WidgetFamily]) -> [Shot] {
  eachSize("decisions", sizes) { AnyView(dec(pvDec, $0)) }
    + eachSize("one", sizes) { AnyView(dec(pvDecOne(), $0)) }
    + eachSize("money", sizes) { AnyView(dec(pvAt("finances"), $0)) }
    + eachSize("mail", sizes) { AnyView(dec(pvAt("mail"), $0)) }
    + eachSize("clear", sizes) { AnyView(dec(pvQuiet(), $0)) }
    + eachSize("tinted", sizes) { AnyView(tinted(dec(pvDec, $0))) }
    + eachSize("locked", sizes) { AnyView(dec(pvDec, $0).redacted(reason: .privacy)) }
    + eachSize("stale", sizes) { AnyView(dec(pvDec, $0, stale: true)) }
    + eachSize("unread", sizes) { AnyView(dec(pvQuiet("failed"), $0)) }
    + eachSize("out", sizes) { AnyView(DecisionsContent(entry: .init(date: pvNow, read: .failed(.signedOut), isPreview: true), family: $0)) }
}
