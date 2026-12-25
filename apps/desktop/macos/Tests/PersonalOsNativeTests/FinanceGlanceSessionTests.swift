import XCTest

@testable import PersonalOsNative

/// The iPhone's session-bound read of the Finances glance and Siri's answers.
final class FinanceGlanceSessionTests: XCTestCase {
  // Monday, December 7, 2026, 15:40 UTC.
  let now = parseDate("2026-12-07T15:40:00Z")!
  let utc = TimeZone(identifier: "UTC")!
  let us = Locale(identifier: "en_US")
  let a = TodaySession(identity: "https://a.test|one", generation: "g1")
  let b = TodaySession(identity: "https://a.test|two", generation: "g2")
  let unlocked = MailWidgetAccess<MailWidgetCredentials>.signedIn(
    MailWidgetCredentials(origin: "https://a.test", token: "fixture"))

  func plain(_ text: String) -> String { text.replacingOccurrences(of: "\u{202F}", with: " ") }

  func glance(
    _ state: FinanceVerdict = .okay, left: Int? = 31_000, reason: String? = nil,
    computedAt: String = "2026-12-07T15:00:00Z", timeZone: String? = "UTC"
  ) -> FinanceGlance {
    FinanceGlance(
      state: state, reason: reason,
      leftToSpend: left.map { FinanceLeftToSpend(amountCents: $0, untilDate: "2026-12-11") },
      categories: [
        FinanceGlanceCategory(
          categoryId: "g", name: "Groceries", budgetCents: 40_000, spentCents: 28_000,
          leftCents: 12_000),
        FinanceGlanceCategory(
          categoryId: "d", name: "Dining", budgetCents: 10_000, spentCents: 11_200,
          leftCents: -1_200),
      ],
      nextBill: FinanceNextBill(
        name: "Internet", amountCents: 7_200, dueDate: "2026-12-10", coveredBeforePayday: true),
      openQuestions: 2,
      goal: FinanceGlanceGoal(
        goalId: "t", name: "Trip", savedCents: 125_000, targetCents: 300_000,
        targetDate: "2027-09-01"),
      computedAt: computedAt, timeZone: timeZone)
  }

  func withCache(_ body: (FinanceGlanceCache) async throws -> Void) async throws {
    let directory = FileManager.default.temporaryDirectory.appendingPathComponent(UUID().uuidString)
    try FileManager.default.createDirectory(at: directory, withIntermediateDirectories: true)
    defer { try? FileManager.default.removeItem(at: directory) }
    try await body(FinanceGlanceCache(container: directory))
  }

  func assertFailure(
    _ expected: TodayReadFailure, _ reader: FinanceSessionReader, _ message: String = "",
    file: StaticString = #filePath, line: UInt = #line
  ) async {
    do {
      _ = try await reader.load()
      XCTFail("Expected a failure. \(message)", file: file, line: line)
    } catch {
      XCTAssertEqual(error as? TodayReadFailure, expected, message, file: file, line: line)
    }
  }

  func testWidgetsShareOneFreshAnswerThenFallBackMarkedStale() async throws {
    try await withCache { cache in
      var time = self.now
      var requests = 0
      var fails = false
      let reader = FinanceSessionReader(
        current: { self.a }, access: { _ in self.unlocked }, cache: cache, now: { time },
        fetch: { _, _ in
          requests += 1
          if fails { throw URLError(.timedOut) }
          return self.glance()
        })
      let first = try await reader.load()
      XCTAssertFalse(first.stale)
      XCTAssertEqual(first.timeZone.secondsFromGMT(), 0)
      time += 299
      let shared = try await reader.load()
      XCTAssertFalse(shared.stale)
      XCTAssertEqual(requests, 1)
      time += 2
      fails = true
      let fallback = try await reader.load()
      XCTAssertTrue(fallback.stale)
      XCTAssertEqual(requests, 2)
    }
  }

  func testLockedReadsOnlyThisSessionsSavedAnswer() async throws {
    try await withCache { cache in
      var active: TodaySession? = self.a
      let reader = FinanceSessionReader(
        current: { active }, access: { _ in .locked }, cache: cache, now: { self.now },
        fetch: { _, _ in
          XCTFail("A locked iPhone has no token to send")
          return self.glance()
        })
      await self.assertFailure(.locked, reader)
      try cache.write(self.glance(), identity: self.a.cacheKey, fetchedAt: self.now)
      let saved = try await reader.load()
      XCTAssertTrue(saved.locked)
      XCTAssertTrue(saved.stale)
      active = self.b
      await self.assertFailure(.locked, reader, "another account's money is never shown")
      active = nil
      await self.assertFailure(.signedOut, reader)
      XCTAssertFalse(FileManager.default.fileExists(atPath: cache.url.path))
    }
  }

  func testASwitchDuringTheRequestPublishesAndSavesNothing() async throws {
    for succeeds in [true, false] {
      try await withCache { cache in
        try cache.write(
          self.glance(), identity: self.a.cacheKey, fetchedAt: self.now.addingTimeInterval(-900))
        var active: TodaySession? = self.a
        let reader = FinanceSessionReader(
          current: { active }, access: { _ in self.unlocked }, cache: cache, now: { self.now },
          fetch: { _, _ in
            active = self.b
            if succeeds { return self.glance(left: 99_900) }
            throw URLError(.timedOut)
          })
        await self.assertFailure(.signedOut, reader)
        XCTAssertNil(cache.read(identity: self.b.cacheKey))
        XCTAssertEqual(
          cache.read(identity: self.a.cacheKey)?.glance.leftToSpend?.amountCents, 31_000)
      }
    }
  }

  func testUnprovenCredentialsAndMissingCalendarsShowNothing() async throws {
    try await withCache { cache in
      try cache.write(self.glance(), identity: self.a.cacheKey, fetchedAt: self.now)
      for (access, expected) in [
        (MailWidgetAccess<MailWidgetCredentials>.unavailable, TodayReadFailure.unavailable),
        (.signedOut, .signedOut),
      ] {
        await self.assertFailure(
          expected,
          FinanceSessionReader(
            current: { self.a }, access: { _ in access }, cache: cache, now: { self.now },
            fetch: { _, _ in self.glance() }))
      }
      cache.clear()
      for zone in [nil, "Nowhere/Else"] as [String?] {
        await self.assertFailure(
          .unavailable,
          FinanceSessionReader(
            current: { self.a }, access: { _ in self.unlocked }, cache: cache, now: { self.now },
            fetch: { _, _ in self.glance(timeZone: zone) }))
      }
    }
  }

  func spoken(_ glance: FinanceGlance, hides: Bool = false, stale: Bool = false) -> FinanceSpoken {
    FinanceSpoken(
      glance, now: now, stale: stale, hidesAmounts: hides, timeZone: utc, locale: us)
  }

  func testCanIAffordAlwaysSaysWhatIsLeft() {
    XCTAssertEqual(
      spoken(glance()).afford(cents: 8_000, currencyCode: "USD"),
      "Yes. That leaves $230 until Friday.")
    XCTAssertEqual(
      spoken(glance()).afford(cents: 31_000, currencyCode: "usd"),
      "Yes. That leaves $0 until Friday.")
    XCTAssertEqual(
      spoken(glance()).afford(cents: 35_000, currencyCode: "USD"),
      "That would leave you $40 short until Friday.")
    XCTAssertEqual(
      spoken(glance(.headsUp, left: -12_000)).afford(cents: 8_000, currencyCode: "USD"),
      "You’re already $120 short until Friday. That would make it $200.")
    XCTAssertEqual(
      spoken(glance()).afford(cents: 8_000, currencyCode: "EUR"), "I can only check prices in USD.")
    XCTAssertEqual(
      spoken(glance()).afford(cents: 0, currencyCode: "USD"), "Tell me a price above zero.")
    XCTAssertEqual(
      spoken(glance(.cantTell, reason: "Chase needs you to sign in again")).afford(
        cents: 8_000, currencyCode: "USD"),
      "Can’t tell yet: Chase needs you to sign in again.")
    XCTAssertEqual(
      plain(spoken(glance(), stale: true).afford(cents: 8_000, currencyCode: "USD")),
      "As of 3:00 PM. Yes. That leaves $230 until Friday.")
  }

  func testLatePaycheckIsNeverCalledToday() {
    var waiting = glance(reason: "$310 left until your paycheck arrives")
    waiting.leftToSpend?.untilDate = "2026-12-07"
    XCTAssertEqual(
      FinanceGlanceText.leftToSpendLine(waiting, now: now, timeZone: utc, locale: us),
      "$310 left until your paycheck arrives")
    XCTAssertEqual(
      spoken(waiting).afford(cents: 8_000, currencyCode: "USD"),
      "Yes. That leaves $230 until your paycheck arrives.")
    XCTAssertEqual(spoken(waiting).payday, "Your paycheck is due but hasn’t shown up yet.")
  }

  func testOtherAnswers() {
    let answers = spoken(glance())
    XCTAssertEqual(answers.okay, "You’re okay. $310 left until Friday.")
    XCTAssertEqual(
      answers.nextBill, "Internet, $72, due Thursday. It’s covered before payday.")
    XCTAssertEqual(answers.payday, "Your next payday is Friday.")
    XCTAssertEqual(
      answers.goal, "Trip: $1,250 of $3,000. The target date is Sep 1, 2027.")
    XCTAssertEqual(answers.questions, "Finances has 2 questions for you.")
    XCTAssertEqual(
      answers.left(for: glance().categories[0]), "$120 left for Groceries this month.")
    XCTAssertEqual(answers.left(for: glance().categories[1]), "Dining is $12 over this month.")
    var empty = glance()
    empty.nextBill = nil
    empty.goal = nil
    empty.openQuestions = 0
    XCTAssertEqual(spoken(empty).nextBill, "nohmi doesn’t see a bill coming up.")
    XCTAssertEqual(spoken(empty).goal, "You don’t have an active money goal.")
    XCTAssertEqual(spoken(empty).questions, "Finances has no questions for you.")
    let unknown = spoken(glance(.cantTell, reason: "nohmi hasn’t found a regular payday yet"))
    XCTAssertEqual(unknown.payday, "Can’t tell yet: nohmi hasn’t found a regular payday yet.")
    var overdue = glance()
    overdue.nextBill = FinanceNextBill(
      name: "Water", amountCents: 4_050, dueDate: "2026-12-03", coveredBeforePayday: false)
    XCTAssertEqual(
      spoken(overdue).nextBill, "Water, $40.50, was due Dec 3. It isn’t covered before payday.")
  }

  func testALockedPhoneHearsTheVerdictOnly() {
    let states = [
      glance(), glance(.headsUp, left: -12_000, reason: "Bills before Friday leave you $120 short"),
      glance(.cantTell, reason: "Chase needs you to sign in again"),
    ]
    XCTAssertEqual(
      states.map { spoken($0, hides: true).okay },
      [
        "You’re okay.", "Heads up. Unlock your iPhone to hear why.",
        "Can’t tell yet. Unlock your iPhone to hear why.",
      ])
    for state in states {
      let answers = spoken(state, hides: true)
      let everything = [
        answers.okay, answers.afford(cents: 8_000, currencyCode: "USD"), answers.nextBill,
        answers.payday, answers.goal, answers.questions, answers.left(for: state.categories[0]),
      ].joined(separator: " ")
      for secret in ["$", "Internet", "Trip", "Groceries", "Chase", "Friday"] {
        XCTAssertFalse(everything.contains(secret), "\(secret) in \(everything)")
      }
    }
    let result = FinanceSessionReader.Result(
      session: a, glance: glance(), timeZone: utc, stale: false, locked: true)
    XCTAssertTrue(result.spoken(now: now, showAmountsWhenLocked: false).hidesAmounts)
    XCTAssertFalse(result.spoken(now: now, showAmountsWhenLocked: true).hidesAmounts)
  }

  func testPrices() {
    XCTAssertEqual(FinancePrice.cents(Decimal(string: "80")!), 8_000)
    XCTAssertEqual(FinancePrice.cents(Decimal(string: "19.99")!), 1_999)
    XCTAssertEqual(FinancePrice.cents(Decimal(string: "0.001")!), 1)
    XCTAssertNil(FinancePrice.cents(0))
    XCTAssertNil(FinancePrice.cents(-5))
    XCTAssertNil(FinancePrice.cents(Decimal(string: "1000000000.01")!))
    XCTAssertNil(FinancePrice.cents(.nan))
  }

  func testGoalAndBillWording() {
    var goal = glance().goal!
    XCTAssertEqual(goal.savedFraction ?? 0, 0.4167, accuracy: 0.001)
    goal.targetCents = nil
    XCTAssertNil(goal.savedFraction)
    XCTAssertEqual(
      FinanceGlanceText.goalProgress(goal, currencyCode: "USD", locale: us), "$1,250 saved")
    XCTAssertNil(FinanceGlanceText.goalProgress(goal, currencyCode: nil, locale: us))
    goal.targetDate = "soon"
    XCTAssertNil(FinanceGlanceText.goalDate(goal, locale: us))
    var bill = glance().nextBill!
    bill.coveredBeforePayday = nil
    XCTAssertNil(FinanceGlanceText.coverage(bill))
    bill.dueDate = "2026-12-07"
    XCTAssertEqual(FinanceGlanceText.due(bill, now: now, timeZone: utc, locale: us), "Due today")
  }
}
