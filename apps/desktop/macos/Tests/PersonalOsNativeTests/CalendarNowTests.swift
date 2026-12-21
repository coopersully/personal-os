import XCTest

@testable import PersonalOsNative

final class CalendarNowTests: XCTestCase {
  func event(_ id: String, _ start: String, _ end: String, join: String? = nil) -> CalendarNow.Event {
    CalendarNow.Event(
      id: id, title: id, startsAt: "2026-12-07T\(start):00Z", endsAt: "2026-12-07T\(end):00Z",
      joinUrl: join)
  }
  func at(_ time: String) -> Date { parseDate("2026-12-07T\(time):00Z")! }
  func today(
    meals: [CalendarNow.Meal] = [], overload: CalendarNow.Span? = nil
  ) -> CalendarNow {
    CalendarNow(
      generatedAt: "2026-12-07T15:00:00Z", timeZone: "UTC", date: "2026-12-07",
      next: event("standup", "15:30", "16:00", join: "https://meet.example.com/x"),
      happeningNow: [event("focus", "14:30", "15:15")],
      later: [event("review", "19:00", "20:00")],
      freeBlocks: [
        CalendarNow.Span(startsAt: "2026-12-07T15:15:00Z", endsAt: "2026-12-07T15:30:00Z", minutes: 15),
        CalendarNow.Span(startsAt: "2026-12-07T16:00:00Z", endsAt: "2026-12-07T19:00:00Z", minutes: 180),
        CalendarNow.Span(startsAt: "2026-12-07T20:00:00Z", endsAt: "2026-12-07T22:00:00Z", minutes: 120),
      ], meals: meals, overload: overload, nothingLeft: false,
      coverage: .init(complete: true, reasons: []))
  }

  func testShowsTheApisNextThenTheRestOfTodayWithFreeBlocks() {
    let m = today().at(at("15:00"))
    XCTAssertEqual(m.now.map(\.id), ["focus"])
    XCTAssertEqual(m.next?.id, "standup")
    XCTAssertEqual(m.next?.joinUrl, "https://meet.example.com/x")
    // The gap before the next event is the countdown, not a row.
    XCTAssertEqual(
      m.rows,
      [
        .free(until: at("19:00"), minutes: 180), .event(event("review", "19:00", "20:00")),
        .free(until: at("22:00"), minutes: 120),
      ])
    XCTAssertNil(m.flag)
  }

  func testUnconfirmedSnapshotsRetainEventsWithoutFreeRowsOrFlags() throws {
    let lunch = CalendarNow.Meal(meal: "lunch", endsAt: "2026-12-07T18:00:00Z", hasRoom: false)
    let overload = CalendarNow.Span(
      startsAt: "2026-12-07T19:00:00Z", endsAt: "2026-12-07T22:30:00Z", minutes: 210)
    let complete = today(meals: [lunch], overload: overload)
    for coverage in [nil, CalendarNow.Coverage(complete: false, reasons: ["stale"])] {
      var payload = complete
      payload.coverage = coverage
      let cached = try JSONDecoder().decode(
        CalendarNow.self, from: JSONEncoder().encode(payload))
      XCTAssertEqual(cached.coverage, coverage)
      let m = cached.at(at("15:00"))
      XCTAssertEqual(m.next?.id, "standup")
      XCTAssertEqual(m.rows, [.event(event("review", "19:00", "20:00"))])
      XCTAssertNil(m.flag)
      XCTAssertNil(cached.at(at("18:30")).flag)
      XCTAssertEqual(m.noNextLabel, "availability unconfirmed")
    }
    let failed = complete.at(at("15:00"), stale: true)
    XCTAssertEqual(failed.rows, [.event(event("review", "19:00", "20:00"))])
    XCTAssertNil(failed.flag)
    XCTAssertEqual(failed.noNextLabel, "availability unconfirmed")
  }

  func testNoShownCommitmentsDoesNotClaimAnEmptyDay() {
    var hiddenOnly = today()
    hiddenOnly.next = nil
    hiddenOnly.happeningNow = []
    hiddenOnly.later = []
    hiddenOnly.freeBlocks = []
    hiddenOnly.nothingLeft = true
    let m = hiddenOnly.at(at("15:00"))
    XCTAssertEqual(m.noNextLabel, "no upcoming commitments shown")
    XCTAssertTrue(m.hasCompleteAvailability)
    XCTAssertTrue(m.rows.isEmpty)
  }

  func testLaterEntriesMoveOnWithoutARefresh() {
    let during = today().at(at("15:45"))
    XCTAssertEqual(during.now.map(\.id), ["standup"])
    XCTAssertEqual(during.next?.id, "review")
    XCTAssertNil(during.next?.joinUrl)
    XCTAssertEqual(during.rows, [.free(until: at("22:00"), minutes: 120)])
    // With nothing next, the rows are the free time still left, measured from the entry.
    let evening = today().at(at("20:30"))
    XCTAssertNil(evening.next)
    XCTAssertEqual(evening.rows, [.free(until: at("22:00"), minutes: 90)])
    XCTAssertTrue(evening.nothingLeft)
  }

  func testSomeoneElsesEventIsListedButNeverNext() {
    var now = today()
    var theirs = event("their 1:1", "16:30", "17:00")
    theirs.countsAsNext = false
    now.later = [theirs] + now.later
    let m = now.at(at("16:10"))
    XCTAssertEqual(m.next?.id, "review")
    XCTAssertTrue(m.rows.contains(.event(theirs)))
    XCTAssertNil(secureJoinURL("http://meet.example.com/x"))
    XCTAssertNotNil(secureJoinURL("https://meet.example.com/x"))
  }

  func testSomeoneElsesRunningEventIsNeverTheHeadline() {
    var now = today()
    var gym = event("gym", "16:00", "17:30")
    gym.countsAsNext = false
    now.happeningNow = [gym]
    let m = now.at(at("16:10"))
    XCTAssertEqual(m.now.map(\.id), ["gym"])
    XCTAssertNil(m.current)
    now.happeningNow = [event("focus", "16:00", "17:30")]
    XCTAssertEqual(now.at(at("16:10")).current?.id, "focus")
  }

  func testFlagsOnlyWhatIsStillTrue() {
    let lunch = CalendarNow.Meal(meal: "lunch", endsAt: "2026-12-07T18:00:00Z", hasRoom: false)
    let dinner = CalendarNow.Meal(meal: "dinner", endsAt: "2026-12-08T01:30:00Z", hasRoom: true)
    let overload = CalendarNow.Span(
      startsAt: "2026-12-07T19:00:00Z", endsAt: "2026-12-07T22:30:00Z", minutes: 210)
    XCTAssertEqual(
      today(meals: [lunch, dinner], overload: overload).at(at("15:00")).flag, .noMealRoom("lunch"))
    XCTAssertEqual(
      today(meals: [lunch, dinner], overload: overload).at(at("18:30")).flag,
      .noBreak(minutes: 210, until: at("22:30")))
    XCTAssertNil(today(meals: [lunch, dinner], overload: overload).at(at("23:00")).flag)
  }

  func testBoundariesAreEveryEdgeStillAhead() {
    let edges = today().boundaries(after: at("15:20"))
    XCTAssertEqual(edges.first, at("15:30"))
    XCTAssertTrue(edges.contains(at("16:00")) && edges.contains(at("22:00")))
    XCTAssertFalse(edges.contains(at("15:15")))
    XCTAssertEqual(edges, edges.sorted())
    XCTAssertEqual(Set(edges).count, edges.count)
  }

  func testDenseTimelineKeepsBothExpiriesAndPlanningMidnight() {
    let now = at("15:00")
    let formatter = ISO8601DateFormatter()
    var dense = today()
    dense.timeZone = "America/New_York"
    dense.later = (1...40).map { index in
      let start = now.addingTimeInterval(Double(index * 15))
      return CalendarNow.Event(
        id: String(index), title: "Busy", startsAt: formatter.string(from: start),
        endsAt: formatter.string(from: start.addingTimeInterval(5)))
    }
    let snapshot = NativeSnapshot(
      schemaVersion: 1, serverUrl: "https://api.example.com", accountId: "a",
      generatedAt: "2026-12-07T14:58:00Z", timeZone: dense.timeZone, tasks: [], reminders: [],
      events: [], financeSummary: nil, stale: false, calendarToday: dense)
    let dates = snapshot.calendarWidgetDates(from: now)
    XCTAssertEqual(dates.count, 60)
    XCTAssertEqual(dates, Set(dates).sorted())
    XCTAssertEqual(dates.first, now)
    XCTAssertEqual(dates[1], now.addingTimeInterval(15))
    XCTAssertTrue(dates.contains(at("15:13")))
    XCTAssertTrue(dates.contains(at("15:15")))
    XCTAssertEqual(dates.last, parseDate("2026-12-08T05:00:00Z"))
  }

  func testDurationText() {
    XCTAssertEqual(durationText(minutes: 45), "45 min")
    XCTAssertEqual(durationText(minutes: 120), "2 h")
    XCTAssertEqual(durationText(minutes: 90), "1 h 30 min")
  }

  func testSnapshotCarriesTheAnswerOnlyWhenCalendarIsShown() throws {
    let json = """
      {"schemaVersion":1,"serverUrl":"https://api.example.com","accountId":"a",
       "generatedAt":"2026-12-07T15:00:00Z","timeZone":"UTC","tasks":[],"reminders":[],"events":[],
       "financeSummary":null,"stale":false,
       "calendarToday":{"generatedAt":"2026-12-07T15:00:00Z","timeZone":"UTC","date":"2026-12-07",
         "next":null,"happeningNow":[],"later":[],"freeBlocks":[],"meals":[],"overload":null,
         "nothingLeft":true}}
      """
    let s = try JSONDecoder().decode(NativeSnapshot.self, from: Data(json.utf8))
    XCTAssertEqual(s.calendarToday?.nothingLeft, true)
    XCTAssertTrue(s.calendarToday!.at(at("15:00")).nothingLeft)
    XCTAssertNotNil(s.filtered(workspaces: ["calendar"]).calendarToday)
    XCTAssertNil(s.filtered(workspaces: ["tasks"]).calendarToday)
    let older = try JSONDecoder().decode(
      NativeSnapshot.self,
      from: Data(json.replacingOccurrences(of: "\"calendarToday\"", with: "\"unused\"").utf8))
    XCTAssertNil(older.calendarToday)
  }
}
