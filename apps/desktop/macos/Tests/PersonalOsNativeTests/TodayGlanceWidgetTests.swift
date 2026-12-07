import XCTest

@testable import PersonalOsNative

// The iPhone additions in TodayGlanceWidget.swift. Shared decoding and the verdict line are
// covered by TodayGlanceTests (the Mac glance PR).
final class TodayGlanceWidgetTests: XCTestCase {
  func item(
    _ n: Int, _ title: String, kind: String = "task", action: String = "complete"
  ) -> TodayGlanceItem {
    TodayGlanceItem(
      id: "\(kind):\(n)", workspace: kind == "mail_thread" ? "mail" : "tasks", kind: kind,
      recordId: "r\(n)", title: title, context: nil, urgency: "overdue", at: nil,
      path: "/tasks?task=r\(n)", action: action, reason: nil)
  }
  func glance(
    kind: TodayGlanceVerdict.Kind = .needsYou, count: Int? = nil,
    lastCheckedAt: String? = "2026-12-07T11:10:00Z", needsYou: [TodayGlanceItem] = [],
    nextEvent: TodayGlanceNextEvent? = nil, money: TodayGlanceMoney? = nil, handled: Int = 0
  ) -> TodayGlance {
    TodayGlance(
      version: 1,
      verdict: TodayGlanceVerdict(
        kind: kind, count: count ?? needsYou.count, lastCheckedAt: lastCheckedAt),
      needsYou: needsYou, checklist: [], nextEvent: nextEvent, money: money,
      handledCount: handled, sources: [], agentConnected: false, timeZone: "America/New_York",
      generatedAt: "2026-12-07T15:00:00Z")
  }
  let standup = TodayGlanceNextEvent(
    recordId: "e", title: "Standup", startsAt: "2026-12-07T20:00:00Z",
    endsAt: "2026-12-07T20:30:00Z", location: nil, leaveBy: nil, path: "/calendar?event=e")

  func testReadsTheApiEnvelopeAndRefusesOtherVersions() throws {
    let body = """
      {"glance":{"version":1,"verdict":{"kind":"needs_you","count":7,"lastCheckedAt":null},
      "needsYou":[{"id":"task:1","workspace":"tasks","kind":"task","recordId":"1","title":"Pay rent",
      "context":"Due 3:00 PM","urgency":"overdue","at":null,"path":"/tasks?task=1",
      "action":"complete","reason":null,"futureRowField":1}],"checklist":[],
      "nextEvent":{"recordId":"e","title":"Standup","startsAt":"2026-12-07T20:00:00.000Z",
      "endsAt":"2026-12-07T20:30:00.000Z","location":null,"leaveBy":null,"path":"/calendar?event=e"},
      "money":null,"handledCount":3,"sources":[],"agentConnected":false,
      "timeZone":"America/New_York","generatedAt":"2026-12-07T15:00:00.000Z","futureField":{"a":1}}}
      """
    let decoded = try TodayGlance.decodeResponse(Data(body.utf8))
    XCTAssertEqual(decoded.verdict.count, 7)
    XCTAssertEqual(decoded.needsYou.first?.title, "Pay rent")
    XCTAssertNil(decoded.nextEvent?.leaveBy)
    XCTAssertEqual(try TodayGlance.decodeResponse(JSONEncoder().encode(decoded)), decoded)
    XCTAssertThrowsError(try TodayGlance.decodeResponse(Data(#"{"glance":{"version":2}}"#.utf8))) {
      XCTAssertEqual($0.localizedDescription, "Update nohmi to read this Today summary")
    }
    XCTAssertThrowsError(try TodayGlance.decodeResponse(Data("{}".utf8)))
  }

  func testACachedGlanceIsNeverClear() {
    let cached = glance(kind: .clear, count: 0).asCached(now: parseDate("2026-12-07T15:01:00Z")!)
    XCTAssertEqual(cached.verdict.kind, .stale)
    XCTAssertEqual(TodayGlanceText.verdictLine(cached), "Last checked 10:00")
  }

  func testLockScreenShowsCountsOnlyUnlessTitlesAreOn() {
    let busy = glance(
      count: 2, needsYou: [item(1, "Pay rent"), item(2, "Sign lease")], nextEvent: standup)
    XCTAssertEqual(TodayGlanceText.lockLine(busy, showTitles: false), "2 need you · next 3:00")
    XCTAssertEqual(TodayGlanceText.lockLine(busy, showTitles: true), "2 need you · Standup 3:00")
    XCTAssertEqual(TodayGlanceText.lockLine(glance(count: 1), showTitles: false), "1 needs you")
    XCTAssertEqual(
      TodayGlanceText.lockLine(glance(kind: .stale, count: 4), showTitles: false),
      "Last checked 6:10")
    var leave = standup
    leave.leaveBy = "2026-12-07T19:40:00Z"
    XCTAssertEqual(
      TodayGlanceText.lockLine(glance(kind: .clear, count: 0, nextEvent: leave), showTitles: false),
      "You're clear · leave 2:40")
    XCTAssertEqual(TodayGlanceText.title(item(1, "Pay rent"), showTitles: false), "A task")
    XCTAssertEqual(
      TodayGlanceText.title(item(3, "Re: offer", kind: "mail_thread"), showTitles: false),
      "An email")
    XCTAssertEqual(TodayGlanceText.title(item(1, "Pay rent"), showTitles: true), "Pay rent")
  }

  func testSpokenAnswersKeepTitlesAndMoneyBehindTheOptIn() {
    let busy = glance(
      count: 5,
      needsYou: [item(1, "Pay rent"), item(2, "Sign lease"), item(3, "Call Dana"), item(4, "X")],
      nextEvent: standup,
      money: TodayGlanceMoney(text: "$420 left to spend this month", path: "/finances"),
      handled: 12)
    XCTAssertEqual(
      TodayGlanceText.needsYouSpoken(busy, showTitles: true),
      "5 things need you. Pay rent, Sign lease, and Call Dana. And 2 more.")
    XCTAssertEqual(TodayGlanceText.needsYouSpoken(busy, showTitles: false), "5 things need you.")
    XCTAssertEqual(
      TodayGlanceText.briefingSpoken(busy, showTitles: false),
      "5 things need you. Your next event is at 3:00 PM. nohmi handled 12 things for you.")
    XCTAssertEqual(
      TodayGlanceText.briefingSpoken(busy, showTitles: true),
      "5 things need you. Pay rent, Sign lease, and Call Dana. And 2 more. Next, Standup at 3:00 PM. $420 left to spend this month. nohmi handled 12 things for you."
    )
    XCTAssertEqual(
      TodayGlanceText.needsYouSpoken(glance(kind: .stale, count: 1), showTitles: false),
      "Last checked 6:10. 1 thing needs you so far.")
  }

  func testRowsAppendOpenChecklistItemsWithoutDuplicates() {
    var g = glance(needsYou: [item(1, "Pay rent")])
    g.checklist = [
      TodayGlanceChecklistItem(
        id: "a", recordId: "r1", kind: "task", title: "Pay rent", done: false, path: "/"),
      TodayGlanceChecklistItem(
        id: "b", recordId: "r9", kind: "reminder", title: "Call", done: false, path: "/"),
      TodayGlanceChecklistItem(
        id: "c", recordId: "r8", kind: "task", title: "Done", done: true, path: "/"),
    ]
    XCTAssertEqual(TodayGlanceText.rows(g).map(\.recordId), ["r1", "r9"])
    XCTAssertEqual(TodayGlanceText.rows(g).last?.action, "complete")
  }

  func testLinksStayInsideTheApp() {
    XCTAssertEqual(todayLinkURL("/mail?thread=t1").absoluteString, "personal-os://mail?thread=t1")
    XCTAssertEqual(todayLinkURL("/").absoluteString, "personal-os:///")
    XCTAssertEqual(todayLinkURL("//evil.test/x").absoluteString, "personal-os:///")
    XCTAssertEqual(todayLinkURL("https://evil.test").absoluteString, "personal-os:///")
  }

  func testCacheIsScopedToOneIdentityAndForgetsActedRows() throws {
    let dir = FileManager.default.temporaryDirectory.appendingPathComponent(UUID().uuidString)
    try FileManager.default.createDirectory(at: dir, withIntermediateDirectories: true)
    defer { try? FileManager.default.removeItem(at: dir) }
    let cache = TodayGlanceCache(container: dir)
    try cache.write(glance(count: 1, needsYou: [item(1, "Pay rent")]), identity: "me")
    XCTAssertNil(cache.read(identity: "someone else"))
    cache.remove(recordId: "r1", identity: "me")
    let after = cache.read(identity: "me")
    XCTAssertEqual(after?.needsYou, [])
    // An emptied cache shows when it was last checked, never "You're clear".
    XCTAssertEqual(after.map(TodayGlanceText.verdictLine), "Last checked 6:10")
    cache.clear()
    XCTAssertNil(cache.read(identity: "me"))
  }
}
