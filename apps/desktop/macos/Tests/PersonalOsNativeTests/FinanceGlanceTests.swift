import XCTest

@testable import PersonalOsNative

final class FinanceGlanceTests: XCTestCase {
  // Monday, December 7, 2026, 15:40 UTC.
  let now = parseDate("2026-12-07T15:40:00Z")!
  let utc = TimeZone(identifier: "UTC")!
  let us = Locale(identifier: "en_US")
  /// Locale time formats may use a narrow no-break space before AM/PM.
  func plain(_ text: String) -> String { text.replacingOccurrences(of: "\u{202F}", with: " ") }

  let body = """
    {"state":"okay","headline":"You’re okay","reason":"$310 left until Friday",
    "reasonCode":"on_track","currencyCode":"USD",
    "leftToSpend":{"amountCents":31000,"untilDate":"2026-12-11"},
    "categories":[{"categoryId":"g","name":"Groceries","budgetCents":40000,"spentCents":28000,"leftCents":12000},
    {"categoryId":"d","name":"Dining","budgetCents":10000,"spentCents":11200,"leftCents":-1200},
    {"categoryId":"bad","name":"Broken"}],
    "nextBill":{"name":"Rent","amountCents":180000,"dueDate":"2026-12-15","coveredBeforePayday":true},
    "openQuestions":2,"goal":null,"computedAt":"2026-12-07T15:00:00.000Z",
    "lastVerdictChange":null,"futureField":{"x":1}}
    """

  func testDecodesBareAndEnvelopedGlances() throws {
    let bare = try FinanceGlance.decode(Data(body.utf8))
    let wrapped = try FinanceGlance.decode(Data("{\"glance\":\(body)}".utf8))
    XCTAssertEqual(bare, wrapped)
    XCTAssertEqual(bare.state, .okay)
    XCTAssertEqual(bare.leftToSpend?.amountCents, 31000)
    XCTAssertEqual(bare.categories.map(\.name), ["Groceries", "Dining"], "malformed rows are dropped")
    XCTAssertEqual(bare.nextBill?.coveredBeforePayday, true)
    XCTAssertEqual(bare.openQuestions, 2)
    // Round-trips through the cache encoding.
    XCTAssertEqual(try FinanceGlance.decode(JSONEncoder().encode(bare)), bare)
    XCTAssertThrowsError(try FinanceGlance.decode(Data("[]".utf8)))
    XCTAssertThrowsError(try FinanceGlance.decode(Data("{\"error\":\"nope\"}".utf8)))
  }

  func testDecodesTheFirstVerdictChangeWithNoPreviousState() throws {
    let first = body.replacingOccurrences(
      of: "\"lastVerdictChange\":null",
      with: "\"lastVerdictChange\":{\"from\":null,\"to\":\"okay\",\"changedAt\":\"2026-12-07T15:00:00.000Z\"}")
    let glance = try FinanceGlance.decode(Data(first.utf8))
    XCTAssertEqual(
      glance.lastVerdictChange,
      FinanceVerdictChange(from: nil, to: "okay", changedAt: "2026-12-07T15:00:00.000Z"))
  }

  func testUnknownStateIsCantTellAndUnknownReasonCodesStillWork() throws {
    let raw = """
      {"state":"celebrating","headline":"Party","reason":"Something new","reasonCode":"brand_new_code",
      "currencyCode":null,"leftToSpend":{"amountCents":5000,"untilDate":"2026-12-11"},
      "categories":[],"openQuestions":0,"computedAt":"2026-12-07T15:00:00Z"}
      """
    let glance = try FinanceGlance.decode(Data(raw.utf8))
    XCTAssertEqual(glance.state, .cantTell)
    XCTAssertEqual(glance.headline, "Can’t tell yet")
    XCTAssertEqual(glance.reasonCode, "brand_new_code")
    XCTAssertNil(FinanceGlanceText.leftToSpendLine(glance, now: now, timeZone: utc, locale: us))
    let missing = try FinanceGlance.decode(Data("{\"state\":null}".utf8))
    XCTAssertEqual(missing.state, .cantTell)
    XCTAssertEqual(missing.categories, [])
  }

  func testMoneyFormatting() {
    XCTAssertEqual(FinanceMoney.format(cents: 31000, currencyCode: "USD", locale: us), "$310")
    XCTAssertEqual(FinanceMoney.format(cents: 31050, currencyCode: "USD", locale: us), "$310.50")
    XCTAssertEqual(FinanceMoney.format(cents: -1200, currencyCode: "USD", locale: us), "-$12")
    XCTAssertEqual(FinanceMoney.format(cents: -1250, currencyCode: nil, locale: us), "—")
    XCTAssertEqual(FinanceMoney.format(cents: -1250, currencyCode: "EUR", locale: us), "-€12.50")
    XCTAssertEqual(FinanceMoney.format(cents: 0, currencyCode: "USD", locale: us), "$0")
    XCTAssertEqual(FinanceMoney.format(cents: 123_456_700, currencyCode: "USD", locale: us), "$1,234,567")
    XCTAssertEqual(FinanceMoney.leftOrOver(cents: 4500, currencyCode: "USD", locale: us), "$45 left")
    XCTAssertEqual(FinanceMoney.leftOrOver(cents: -1200, currencyCode: "USD", locale: us), "$12 over")
  }

  func testUntilPhrasesAndLeftToSpendLine() throws {
    let glance = try FinanceGlance.decode(Data(body.utf8))
    XCTAssertEqual(
      FinanceGlanceText.leftToSpendLine(glance, now: now, timeZone: utc, locale: us),
      "$310 left until Friday")
    XCTAssertEqual(FinanceGlanceText.until("2026-12-07", now: now, timeZone: utc, locale: us), "today")
    XCTAssertEqual(FinanceGlanceText.until("2026-12-08", now: now, timeZone: utc, locale: us), "tomorrow")
    XCTAssertEqual(FinanceGlanceText.until("2026-12-21", now: now, timeZone: utc, locale: us), "Dec 21")
    XCTAssertNil(FinanceGlanceText.until("soon", now: now, timeZone: utc, locale: us))
  }

  func testOutOfDateRule() throws {
    var glance = try FinanceGlance.decode(Data(body.utf8))
    glance.computedAt = "2026-12-07T12:41:00Z"  // 2h59m old
    XCTAssertFalse(glance.isOutOfDate(now: now, fromCache: false))
    XCTAssertTrue(glance.isOutOfDate(now: now, fromCache: true), "a cached fallback is never current")
    glance.computedAt = "2026-12-07T12:39:00Z"  // 3h01m old
    XCTAssertTrue(glance.isOutOfDate(now: now, fromCache: false))
    glance.computedAt = nil
    XCTAssertTrue(glance.isOutOfDate(now: now, fromCache: false))
    glance.computedAt = "2026-12-07T09:40:00Z"
    XCTAssertEqual(plain(FinanceGlanceText.asOf(glance, now: now, timeZone: utc, locale: us)), "As of 9:40 AM")
    glance.computedAt = "2026-12-06T09:40:00Z"
    XCTAssertEqual(
      plain(FinanceGlanceText.asOf(glance, now: now, timeZone: utc, locale: us)), "As of Dec 6 at 9:40 AM")
  }

  func testCacheIsIsolatedByIdentity() throws {
    let directory = FileManager.default.temporaryDirectory.appendingPathComponent(UUID().uuidString)
    try FileManager.default.createDirectory(at: directory, withIntermediateDirectories: true)
    defer { try? FileManager.default.removeItem(at: directory) }
    let cache = FinanceGlanceCache(container: directory)
    let glance = try FinanceGlance.decode(Data(body.utf8))
    XCTAssertNil(cache.read(identity: "https://a.test|one"))
    try cache.write(glance, identity: "https://a.test|one", fetchedAt: now)
    XCTAssertEqual(cache.read(identity: "https://a.test|one")?.glance, glance)
    XCTAssertEqual(cache.read(identity: "https://a.test|one")?.fetchedAt, now)
    XCTAssertNil(cache.read(identity: "https://a.test|two"))
    XCTAssertNil(cache.read(identity: "https://b.test|one"))
    // A new identity replaces the old one; the first can no longer read anything.
    try cache.write(glance, identity: "https://a.test|two", fetchedAt: now)
    XCTAssertNil(cache.read(identity: "https://a.test|one"))
    cache.clear()
    XCTAssertNil(cache.read(identity: "https://a.test|two"))
  }

  func testSpokenAnswers() throws {
    let okay = try FinanceGlance.decode(Data(body.utf8))
    XCTAssertEqual(
      FinanceGlanceText.spoken(okay, now: now, timeZone: utc, locale: us),
      "You’re okay. $310 left until Friday.")
    var noReason = okay
    noReason.reason = nil
    XCTAssertEqual(
      FinanceGlanceText.spoken(noReason, now: now, timeZone: utc, locale: us),
      "You’re okay. $310 left until Friday.")
    let cantTell = FinanceGlance(
      state: .cantTell, reason: "Chase needs you to sign in again.", reasonCode: "connection",
      leftToSpend: FinanceLeftToSpend(amountCents: 31000, untilDate: "2026-12-11"),
      computedAt: "2026-12-07T15:00:00Z")
    let spoken = FinanceGlanceText.spoken(cantTell, now: now, timeZone: utc, locale: us)
    XCTAssertEqual(spoken, "Can’t tell yet: Chase needs you to sign in again.")
    XCTAssertFalse(spoken.contains("$"))
    let headsUp = FinanceGlance(
      state: .headsUp, reason: "Bills before Friday leave you $120 short",
      computedAt: "2026-12-07T15:00:00Z")
    XCTAssertEqual(
      FinanceGlanceText.spoken(headsUp, now: now, timeZone: utc, locale: us),
      "Heads up: Bills before Friday leave you $120 short.")
    XCTAssertEqual(
      FinanceGlanceText.spoken(FinanceGlance(state: .notSetUp, computedAt: nil), now: now),
      "Finances isn’t set up yet. Open nohmi to set it up.")
    var old = okay
    old.computedAt = "2026-12-07T09:40:00Z"
    XCTAssertEqual(
      plain(FinanceGlanceText.spoken(old, now: now, outOfDate: true, timeZone: utc, locale: us)),
      "As of 9:40 AM. You’re okay. $310 left until Friday.")
  }

  func testCantTellNeverFallsBackToAnAmount() {
    let glance = FinanceGlance(
      state: .cantTell, leftToSpend: FinanceLeftToSpend(amountCents: 31000, untilDate: "2026-12-11"),
      computedAt: "2026-12-07T15:00:00Z")
    let line = FinanceGlanceText.line(glance, now: now, timeZone: utc, locale: us)
    XCTAssertEqual(line, "Open nohmi to see why.")
    XCTAssertFalse(FinanceVerdict.cantTell.showsAmounts)
    XCTAssertFalse(FinanceVerdict.notSetUp.showsAmounts)
  }

  func testCategoryProgressNeverExceedsTheBar() {
    let over = FinanceGlanceCategory(
      categoryId: "d", name: "Dining", budgetCents: 10000, spentCents: 11200, leftCents: -1200)
    XCTAssertTrue(over.isOver)
    XCTAssertEqual(over.spentFraction, 1)
    let none = FinanceGlanceCategory(
      categoryId: "z", name: "Zero", budgetCents: 0, spentCents: 0, leftCents: 0)
    XCTAssertEqual(none.spentFraction, 0)
  }

  func testWidgetSnapshotCarriesTheFinancePrivacyChoice() throws {
    let snapshot = NativeSnapshot(
      schemaVersion: 1, serverUrl: "https://api.example.com", accountId: "a",
      generatedAt: "2026-12-07T15:00:00Z", timeZone: "UTC", tasks: [], reminders: [], events: [],
      financeSummary: "USD 10.00 spent", stale: false)
    XCTAssertNil(snapshot.financesVisible, "an unfiltered snapshot keeps Finance widgets closed")
    XCTAssertEqual(snapshot.filtered(workspaces: ["tasks"]).financesVisible, false)
    XCTAssertEqual(snapshot.filtered(workspaces: ["tasks"]).visibleWorkspaces, ["tasks"])
    XCTAssertEqual(snapshot.filtered(workspaces: ["tasks", "finances"]).financesVisible, true)
    // Snapshots written before the flag existed decode as closed.
    var json = try JSONSerialization.jsonObject(with: JSONEncoder().encode(snapshot)) as! [String: Any]
    json.removeValue(forKey: "financesVisible")
    let decoded = try JSONDecoder().decode(
      NativeSnapshot.self, from: JSONSerialization.data(withJSONObject: json))
    XCTAssertNil(decoded.financesVisible)
  }

  func testFinanceDatesFollowOwnerAcrossCacheReloadAndZoneChanges() async throws {
    let directory = FileManager.default.temporaryDirectory.appendingPathComponent(UUID().uuidString)
    try FileManager.default.createDirectory(at: directory, withIntermediateDirectories: true)
    defer { try? FileManager.default.removeItem(at: directory) }
    let store = WidgetSnapshotFileStore(container: directory)
    var owner = NativeSnapshot(
      schemaVersion: 1, serverUrl: "https://api.example.com", accountId: "a",
      generatedAt: "2026-12-08T01:00:00Z", timeZone: "America/New_York", tasks: [], reminders: [],
      events: [], financeSummary: nil, stale: false).filtered(workspaces: ["finances"])
    let instant = try XCTUnwrap(parseDate(owner.generatedAt))
    let json = body.replacingOccurrences(of: "2026-12-11", with: "2026-12-08")
    let glance = try FinanceGlance.decode(Data(json.utf8))
    try store.write(owner)
    let first = try await store.loadFinance(now: instant) { _ in glance }
    let cache = WidgetSnapshotFileStore(container: directory)
    let offline = try await cache.loadFinance(now: instant.addingTimeInterval(301)) { _ in
      throw URLError(.notConnectedToInternet)
    }
    XCTAssertTrue(offline.fromCache)
    for entry in [first, offline] {
      XCTAssertEqual(entry.timeZone.identifier, "America/New_York")
      XCTAssertEqual(
        FinanceGlanceText.leftToSpendLine(
          entry.glance, now: instant, timeZone: entry.timeZone, locale: us), "$310 left until tomorrow")
      for (now, payday) in [
        ("2027-03-15T03:59:00Z", "2027-03-15"), ("2027-11-08T04:59:00Z", "2027-11-08"),
      ] {
        XCTAssertEqual(
          FinanceGlanceText.until(
            payday, now: try XCTUnwrap(parseDate(now)), timeZone: entry.timeZone, locale: us),
          "tomorrow")
      }
    }
    owner.timeZone = "Asia/Tokyo"
    try store.write(owner)
    XCTAssertFalse(first.isVisible(in: store.read()))
    let moved = try await store.loadFinance(now: instant) { _ in glance }
    XCTAssertEqual(
      FinanceGlanceText.leftToSpendLine(
        moved.glance, now: instant, timeZone: moved.timeZone, locale: us),
      "$310 left until your paycheck arrives")
    owner.timeZone = "unknown"
    try store.write(owner)
    do {
      _ = try await store.loadFinance(now: instant) { _ in glance }
      XCTFail("A missing owner calendar must not expose a device-relative payday")
    } catch FinanceWidgetFailure.unavailable {}
  }

  func testRevocationDuringFinanceRefreshAlsoInvalidatesScheduledEntries() async throws {
    let directory = FileManager.default.temporaryDirectory.appendingPathComponent(UUID().uuidString)
    try FileManager.default.createDirectory(at: directory, withIntermediateDirectories: true)
    defer { try? FileManager.default.removeItem(at: directory) }
    let store = WidgetSnapshotFileStore(container: directory)
    let cache = FinanceGlanceCache(container: directory)
    let owner = NativeSnapshot(
      schemaVersion: 1, serverUrl: "https://api.example.com", accountId: "a",
      generatedAt: "2026-12-07T15:00:00Z", timeZone: "UTC", tasks: [], reminders: [], events: [],
      financeSummary: nil, stale: false)
    let enabled = owner.filtered(workspaces: ["finances"])
    let glance = try FinanceGlance.decode(Data(body.utf8))
    for change in ["disable", "reenable", "signout", "switch"] {
      for succeeds in [false, true] {
        try store.write(enabled)
        let first = try await store.loadFinance(now: now) { _ in glance }
        try store.write(enabled)
        XCTAssertTrue(first.isVisible(in: store.read()))
        let later = now.addingTimeInterval(301)
        let fallback = try await store.loadFinance(now: later) { _ in throw URLError(.timedOut) }
        XCTAssertTrue(fallback.fromCache)
        do {
          _ = try await store.loadFinance(now: later) { _ in
            switch change {
            case "signout": try store.clear()
            case "switch":
              var other = enabled
              other.accountId = "b"
              try store.write(other)
            default:
              try store.write(owner.filtered(workspaces: []))
              if change == "reenable" { try store.write(enabled) }
            }
            if succeeds { return glance }
            throw URLError(.timedOut)
          }
          XCTFail("Returned revoked amounts after \(change)")
        } catch is FinanceWidgetFailure {}
        XCTAssertFalse(first.isVisible(in: store.read()))
        XCTAssertFalse(FileManager.default.fileExists(atPath: cache.url.path))
      }
    }
  }
}
