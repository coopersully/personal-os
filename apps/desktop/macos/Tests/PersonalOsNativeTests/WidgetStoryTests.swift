import XCTest

@testable import PersonalOsNative

final class WidgetStoryTests: XCTestCase {
  private let now = parseDate("2027-01-13T14:48:00Z")!
  private let zone = TimeZone(identifier: "America/New_York")!
  private let locale = Locale(identifier: "en_US")
  private let small = ArtCanvas(width: 170)

  // MARK: Finances

  private func finance(
    _ state: FinanceVerdict = .okay, left: Int? = 31_000, until: String = "2027-01-22",
    bills: [FinanceBillsDay]? = [.init(dueDate: "2027-01-15", amountCents: 6_500)],
    outOfDate: Bool = false, hidden: Bool = false,
    change: (inout FinanceGlance) -> Void = { _ in }
  ) -> FinanceStory {
    var glance = FinanceGlance(
      state: state, leftToSpend: left.map { .init(amountCents: $0, untilDate: until) },
      categories: [
        .init(
          categoryId: "a", name: "Groceries", budgetCents: 40_000, spentCents: 28_000,
          leftCents: 12_000)
      ],
      nextBill: .init(
        name: "Internet", amountCents: 6_500, dueDate: "2027-01-15", coveredBeforePayday: true),
      billsToPayday: bills,
      goal: .init(goalId: "g", name: "Summer trip", savedCents: 125_000, targetCents: 300_000),
      computedAt: "2027-01-13T14:40:00Z")
    change(&glance)
    return FinanceStory(
      glance: glance, now: now, timeZone: zone, outOfDate: outOfDate, hidden: hidden,
      locale: locale)
  }
  private func words(_ marks: [ArtMark]) -> [String] {
    marks.compactMap {
      if case .text(let text) = $0.shape { return text.value }
      return nil
    }
  }

  func testTheHillEndsAtWhatIsLeftAndDropsOncePerBill() throws {
    let hill = try XCTUnwrap(
      WidgetArt.hill(
        small, days: 9, leftCents: 31_000,
        bills: [.init(day: 5, cents: 12_000), .init(day: 2, cents: 6_500)]))
    XCTAssertEqual(hill.dots.count, 2)
    XCTAssertLessThan(hill.start.y, hill.dots[0].y)
    XCTAssertLessThan(hill.dots[0].y, hill.dots[1].y)
    XCTAssertLessThan(hill.dots[0].x, hill.dots[1].x)
    XCTAssertNil(hill.keep)
    // Money going under shows the line it goes under.
    let short = try XCTUnwrap(
      WidgetArt.hill(small, days: 9, leftCents: -4_000, bills: [.init(day: 2, cents: 6_500)]))
    XCTAssertLessThan(try XCTUnwrap(short.keep), short.dots[0].y)
    XCTAssertNil(WidgetArt.hill(small, days: 0, leftCents: 1, bills: []))
  }

  func testVerdictColorsAreAnswersAboutNow() {
    XCTAssertEqual(finance().verdict().sky, .okay)
    XCTAssertEqual(finance(.headsUp).verdict().sky, .tight)
    XCTAssertEqual(finance(.cantTell).verdict().sky, .fog)
    let old = finance(outOfDate: true).verdict()
    XCTAssertEqual(old.sky, .fog)
    XCTAssertTrue(try XCTUnwrap(old.note).hasPrefix("As of"))
    XCTAssertNil(finance().verdict().note)
  }

  func testAHiddenScreenDrawsOnlyTheDaysToPayday() {
    let hidden = finance(hidden: true)
    let days = WidgetArt.days(small, untilPayday: 9)
    XCTAssertEqual(hidden.verdict().art(small, false), days)
    XCTAssertNotEqual(finance().verdict().art(small, false), days)
    XCTAssertEqual(hidden.leftToSpend(medium: false).art(small, false), days)
    XCTAssertEqual(hidden.leftToSpend(medium: true).art(small, false), days)
    XCTAssertEqual(hidden.nextBill().title, "Next bill")
    XCTAssertEqual(hidden.goal().title, "Your goal")
    XCTAssertEqual(hidden.goal().art(small, false), WidgetArt.summit(small, share: nil))
    for story in [hidden.verdict(), hidden.leftToSpend(medium: false), hidden.nextBill()] {
      XCTAssertTrue(words(story.art(small, false)).isEmpty)
      XCTAssertNil(story.spoken)
    }
    // Whatever still holds an amount or a name is marked for redaction.
    XCTAssertTrue(hidden.verdict().detailIsPrivate)
    XCTAssertTrue(hidden.leftToSpend(medium: false).titleIsPrivate)
    XCTAssertTrue(finance().nextBill().titleIsPrivate)
    XCTAssertTrue(finance().goal().titleIsPrivate)
  }

  func testWithoutTheBillsOrAPaydayNoHillIsInvented() {
    XCTAssertEqual(
      finance(bills: nil).verdict().art(small, false), WidgetArt.days(small, untilPayday: 9))
    XCTAssertEqual(
      finance(until: "2027-01-13").verdict().art(small, false), WidgetArt.waitingForPay(small))
    XCTAssertTrue(finance(left: nil).verdict().art(small, false).isEmpty)
    XCTAssertTrue(finance(.notSetUp).verdict().art(small, false).isEmpty)
  }

  func testLeftToSpendSaysWhatTheWaterShows() {
    let story = finance().leftToSpend(medium: false)
    XCTAssertEqual(story.caption, "Left to spend")
    XCTAssertEqual(story.title, "$310")
    XCTAssertEqual(story.detail, "until Jan 22")
    XCTAssertEqual(words(story.art(small, false)), ["$280 of $400 spent"])
    let tanks = finance().leftToSpend(medium: true)
    XCTAssertEqual(words(tanks.art(ArtCanvas(width: 364), false)), ["Groceries", "$120 left"])
    XCTAssertEqual(tanks.spoken, "Groceries, $120 left")
    XCTAssertFalse(FinanceStory.isTight(spent: 85, budget: 100))
    XCTAssertTrue(FinanceStory.isTight(spent: 86, budget: 100))
    XCTAssertTrue(FinanceStory.isTight(spent: 1, budget: 0))
    // A short label never promises more than there is.
    XCTAssertEqual(
      FinanceMoney.shortLeftOrOver(cents: 1_499, currencyCode: "USD", locale: locale), "$14 left")
    XCTAssertEqual(
      FinanceMoney.shortLeftOrOver(cents: -1_201, currencyCode: "USD", locale: locale), "$13 over")
  }

  func testALargeVerdictListsWhatIsBehindItOnce() {
    // "$310 left until Jan 22" is already said over the hill.
    XCTAssertEqual(finance().facts.map(\.title), ["Internet, $65", "Summer trip"])
    let tight = finance(.headsUp) { $0.reason = "Rent lands before payday" }
    XCTAssertEqual(tight.facts.map(\.title), ["$310 left", "Internet, $65", "Summer trip"])
    XCTAssertTrue(finance(hidden: true).facts.isEmpty)
    XCTAssertTrue(finance(.cantTell).facts.isEmpty)
  }

  func testATallSkyKeepsClearOfTheSheet() {
    for canvas in [
      ArtCanvas(width: 364, height: 220, covered: 22), ArtCanvas(width: 356, height: 382, beside: 22),
    ] {
      let sky = WidgetArt.daySky(
        .init(from: 7, to: 23, now: 10, bars: [], free: [], top: 64, barLift: 58, barHeight: 30,
          plain: false), canvas)
      for mark in sky {
        if case .text(let text) = mark.shape { XCTAssertLessThan(text.at.y, canvas.floor) }
      }
      XCTAssertFalse(sky.isEmpty)
    }
  }

  func testNextBillAndGoalWords() {
    XCTAssertEqual(finance().nextBill().title, "Internet, $65")
    XCTAssertEqual(finance().nextBill().detail, "Due Friday. You\u{2019}re covered.")
    XCTAssertEqual(finance().nextBill().sky, .ground)
    let short = finance { $0.nextBill?.coveredBeforePayday = false }.nextBill()
    XCTAssertEqual(short.sky, .tight)
    XCTAssertEqual(finance { $0.nextBill = nil }.nextBill().title, "No bill coming up")
    XCTAssertEqual(finance().goal().detail, "$1,250 of $3,000")
    XCTAssertTrue(finance { $0.goal = nil }.goal().art(small, false).isEmpty)
  }

  func testDecodesBillsAllOrNothing() throws {
    func bills(_ json: String) throws -> [FinanceBillsDay]? {
      try FinanceGlance.decode(
        Data(#"{"state":"okay","currencyCode":"USD","billsToPayday":\#(json)}"#.utf8)
      ).billsToPayday
    }
    XCTAssertEqual(
      try bills(#"[{"dueDate":"2027-01-15","amountCents":6500}]"#),
      [.init(dueDate: "2027-01-15", amountCents: 6_500)])
    XCTAssertEqual(try bills("[]"), [])
    XCTAssertNil(try bills("null"))
    XCTAssertNil(try bills(#"[{"dueDate":"2027-01-15"}]"#))
  }

  // MARK: Mail

  private func mail(
    _ people: [(String, String, String)], total: Int? = nil, handled: Int = 45,
    checked: String? = "2027-01-13T14:40:00Z"
  ) -> MailGlance {
    MailGlance(
      version: 1, accounts: [],
      needsReply: people.enumerated().map { index, person in
        MailGlanceNeedsReply(
          threadId: "\(index)", accountId: "", from: .init(name: person.0, address: person.0),
          subject: person.1, waitingSince: person.2, reason: nil, draftReady: false)
      }, waitingOn: [], nextNewSender: nil,
      counts: .init(
        needReply: total ?? people.count, waiting: 0, newSenders: 0, handledToday: handled),
      checkedAt: checked, generatedAt: "2027-01-13T14:40:00Z")
  }

  func testMailNamesWhoIsWaiting() {
    let three = mail([
      ("Dana", "Lease", "2027-01-10T15:00:00Z"), ("Rosa", "Walkthrough", "2027-01-12T15:00:00Z"),
      ("Mom", "Photos", "2027-01-13T12:00:00Z"),
    ])
    let story = MailStory.needsYou(
      three, stale: false, now: now, size: .small, timeZone: zone, locale: locale)
    XCTAssertEqual(story.title, "Dana is waiting")
    XCTAssertEqual(story.detail, "Lease, since Sunday")
    XCTAssertEqual(MailStory.waiting(three), "3 people are waiting on you")
    XCTAssertEqual(MailStory.waiting(mail([("Dana", "", "")], total: 9)), "9 emails need a reply")
    XCTAssertEqual(
      MailStory.needsYou(
        three, stale: false, now: now, size: .large, timeZone: zone, locale: locale
      ).detail, "And 2 more emails. 45 handled today.")
    let hidden = MailStory.needsYou(three, stale: false, now: now, size: .large, hidden: true)
    XCTAssertFalse(hidden.label.contains("Dana"))
    XCTAssertFalse(words(hidden.art(ArtCanvas(width: 364), false)).contains("Dana"))
  }

  func testAnEmptyInboxIsAnAllClearOnlyWhenFresh() {
    let empty = mail([])
    func title(_ glance: MailGlance, stale: Bool) -> String {
      MailStory.needsYou(glance, stale: stale, now: now, size: .small, timeZone: zone).title
    }
    XCTAssertEqual(title(empty, stale: false), "Nobody\u{2019}s waiting")
    XCTAssertEqual(title(empty, stale: true), "Mail may have changed")
    XCTAssertEqual(title(mail([], checked: nil), stale: false), "Your mail is on its way")
  }

  // MARK: Calendar

  private func calendar(complete: Bool = true) -> CalendarNow {
    func event(_ id: String, _ from: String, _ to: String) -> CalendarNow.Event {
      .init(
        id: id, title: id, startsAt: "2027-01-13T\(from):00Z", endsAt: "2027-01-13T\(to):00Z")
    }
    var today = CalendarNow(
      generatedAt: "2027-01-13T14:45:00Z", timeZone: "America/New_York", date: "2027-01-13",
      next: event("Design review", "15:30", "16:15"), happeningNow: [],
      later: [event("Lunch", "17:30", "18:15"), event("Standup", "20:00", "20:45")],
      freeBlocks: [
        .init(startsAt: "2027-01-13T20:45:00Z", endsAt: "2027-01-14T00:00:00Z", minutes: 195)
      ], meals: [], overload: nil, nothingLeft: false)
    today.coverage = .init(complete: complete, reasons: [])
    return today
  }
  private func calendarStory(
    _ today: CalendarNow, at date: Date? = nil, stale: Bool = false, countsDown: Bool = true
  ) -> CalendarStory {
    let at = date ?? now
    return CalendarStory(
      today: today, moment: today.at(at), now: at, stale: stale, countsDown: countsDown)
  }

  func testCalendarSaysWhatIsNextAndDrawsTheRest() {
    let story = calendarStory(calendar())
    XCTAssertEqual(story.story(medium: false).title, "Design review")
    XCTAssertEqual(story.story(medium: false).detail, "in 42 min")
    XCTAssertEqual(story.story(medium: true).title, "Design review in 42 min")
    XCTAssertEqual(story.story(medium: true).detail, "2 more today. Free from 3:45 to 7:00.")
    XCTAssertEqual(story.bars.map(\.start), [10.5, 12.5, 15])
    XCTAssertEqual(
      calendarStory(calendar(), countsDown: false).story(medium: false).detail, "at 10:30")
  }

  func testTheListKeepsOthersEventsInTheirPlace() {
    var today = calendar()
    // Someone else's, so it never becomes the next event, but it still comes first.
    today.later.append(
      .init(
        id: "Theirs", title: "Theirs", startsAt: "2027-01-13T15:00:00Z",
        endsAt: "2027-01-13T15:30:00Z", countsAsNext: false))
    let story = calendarStory(today)
    XCTAssertEqual(story.story(medium: false).title, "Design review")
    let titles = ["Theirs", "Design review", "Lunch", "Standup"]
    XCTAssertEqual(story.lines(freeTime: false).map(\.title), titles)
    XCTAssertEqual(story.lines(freeTime: true).map(\.title), titles + ["Free until 7:00"])
  }

  func testFreeTimeIsClaimedOnlyWhenEveryCalendarWasRead() {
    let after = parseDate("2027-01-13T14:50:00Z")!
    var open = calendar()
    open.next?.startsAt = "2027-01-13T18:00:00Z"
    open.next?.endsAt = "2027-01-13T19:00:00Z"
    open.later = []
    XCTAssertEqual(calendarStory(open, at: after).story(medium: false).title, "Free until 1:00")
    var unsure = calendar(complete: false)
    XCTAssertFalse(
      (calendarStory(unsure).story(medium: true).detail ?? "").contains("Free"))
    unsure.next = nil
    unsure.later = []
    XCTAssertEqual(calendarStory(unsure).story(medium: false).title, "No more events shown")
    let old = calendarStory(calendar(), stale: true).story(medium: false)
    XCTAssertEqual(old.sky, .fog)
    XCTAssertEqual(old.note, "Last checked 9:45")
  }

  // MARK: Today

  private func today(
    _ kind: TodayGlanceVerdict.Kind = .needsYou, rows: [TodayGlanceItem] = [], left: Int? = 3
  ) -> TodayGlance {
    TodayGlance(
      version: 1,
      verdict: .init(kind: kind, count: rows.count, lastCheckedAt: "2027-01-13T11:10:00Z"),
      needsYou: rows, checklist: [],
      nextEvent: left == 0
        ? nil
        : .init(
          recordId: "e", title: "lunch", startsAt: "2027-01-13T17:30:00Z",
          endsAt: "2027-01-13T18:15:00Z", path: "/calendar"),
      handledCount: 0, sources: [], agentConnected: false, timeZone: "America/New_York",
      generatedAt: "2027-01-13T14:45:00Z", eventsLeft: left)
  }
  private func row(_ kind: String, _ title: String, person: String? = nil) -> TodayGlanceItem {
    TodayGlanceItem(
      id: title, workspace: kind == "mail_thread" ? "mail" : "tasks", kind: kind, recordId: title,
      title: title, urgency: "due_today", path: "/", action: "open", person: person)
  }
  private func title(_ glance: TodayGlance, at date: Date? = nil) -> String {
    let at = date ?? now
    return TodayHeadline.make(
      glance, verdict: glance.effectiveVerdict(now: at, hostStale: false), now: at
    ).title
  }

  func testTodaysTitleIsTheDayNotACount() {
    XCTAssertEqual(
      title(today(rows: [row("mail_thread", "Lease", person: "Dana")])),
      "Lunch at 12:30, then two more. Dana is waiting on you.")
    XCTAssertEqual(
      title(today(rows: [row("task", "Renew passport")], left: 1)),
      "Lunch at 12:30, then you\u{2019}re free. \u{201C}Renew passport\u{201D} is due.")
    XCTAssertEqual(title(today(.clear, left: nil)), "Lunch at 12:30.")
    var said = today()
    said.day = .init(sentence: "Three meetings, then a free evening")
    XCTAssertEqual(title(said), "Three meetings, then a free evening")
    XCTAssertEqual(
      title(today(.clear, left: 0)), "Nothing on your calendar, and nothing needs you")
    var many = today(rows: [row("mail_thread", "Lease", person: "Dana")], left: 0)
    many.more = [.init(workspace: "mail", count: 3)]
    XCTAssertEqual(title(many), "Four emails need a reply.")
  }

  func testAnOldDayIsGrayAndNeverClear() {
    let late = now.addingTimeInterval(3600)
    let glance = today(.clear, left: 0)
    let headline = TodayHeadline.make(
      glance, verdict: glance.effectiveVerdict(now: late, hostStale: false), now: late)
    XCTAssertEqual(headline.title, "Your day may have changed")
    XCTAssertEqual(headline.detail, "Last checked 9:45")
    XCTAssertEqual(headline.sky, .unknown)
    // One workspace behind doesn't gray out a day that was just read, but it isn't clear either.
    var behind = today(.stale, left: 0)
    behind.sources = [.init(workspace: "mail", coverage: "stale")]
    let partly = TodayHeadline.make(behind, verdict: behind.verdict, now: now)
    XCTAssertEqual(partly.title, "Nothing needs you so far")
    XCTAssertEqual(partly.detail, "Mail isn\u{2019}t checked yet")
  }

  // MARK: Tasks

  func testStonesStandForTodaysItems() {
    XCTAssertEqual(
      WidgetArt.stones(done: 1, open: 2).states, [.done, .next, .open])
    let many = WidgetArt.stones(done: 13, open: 7)
    XCTAssertEqual(many.each, 2)
    // Six pairs are finished and the seventh is only half done.
    XCTAssertEqual(many.states.filter { $0 == .done }.count, 6)
    XCTAssertEqual(TasksStory(open: 3, finished: nil).number?.word, "left")
    XCTAssertEqual(TasksStory(open: 0, finished: 7).number?.value, 7)
    XCTAssertEqual(TasksStory(open: 0, finished: 7).number?.word, "done")
    XCTAssertNil(TasksStory(open: 0, finished: nil).number)
    XCTAssertEqual(TasksStory(open: 3, finished: 4).spoken, "3 left today. 4 finished")
  }

  func testCheckingOffTodaysItemFillsAStone() {
    let snapshot = TodayChecklistSnapshot(
      version: 1, generatedAt: "2027-01-13T14:40:00Z",
      items: [
        .init(id: "a", kind: .task, title: "a", dueAt: "2027-01-13T14:30:00Z"),
        .init(id: "b", kind: .task, title: "b", dueAt: "2027-01-19T14:30:00Z"),
      ], finishedToday: 2)
    XCTAssertEqual(snapshot.removing(id: "a", kind: .task, now: now).finishedToday, 3)
    XCTAssertEqual(snapshot.removing(id: "b", kind: .task, now: now).finishedToday, 2)
    var unread = snapshot
    unread.finishedToday = nil
    XCTAssertNil(unread.removing(id: "a", kind: .task, now: now).finishedToday)
  }
}
