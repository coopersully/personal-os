import UserNotifications
import XCTest

@testable import PersonalOsNative

final class NativeTests: XCTestCase {
  let now = parseDate("2026-09-08T16:00:00Z")!
  func testNativePreferenceMigrationPreservesNewerValuesAndNotificationHistory() throws {
    let suite = "NativePreferenceTests.\(UUID())"
    let defaults = try XCTUnwrap(UserDefaults(suiteName: suite))
    defer { defaults.removePersistentDomain(forName: suite) }

    let identity = "https://api.example.com|a"
    let previousIdentity = "previous.native.identityFingerprint"
    let previousServer = "previous.native.serverFingerprint"
    let previousLedger = "previous.notificationLedger.v1"
    defaults.set("previous." + nativeFingerprint(identity).dropFirst("personal-os.".count), forKey: previousIdentity)
    defaults.set("older", forKey: previousServer)
    defaults.set("current", forKey: NativePreference.serverFingerprint.key)
    defaults.set(["alert": 100.0], forKey: previousLedger)

    NativePreference.migrate(in: defaults, domain: suite)
    NativePreference.migrate(in: defaults, domain: suite)

    XCTAssertEqual(
      defaults.string(forKey: NativePreference.identityFingerprint.key), nativeFingerprint(identity))
    XCTAssertTrue(nativeFingerprint(identity).hasPrefix("personal-os."))
    XCTAssertNotEqual(nativeFingerprint(identity), nativeFingerprint("https://api.example.com|b"))
    XCTAssertEqual(defaults.string(forKey: NativePreference.serverFingerprint.key), "current")
    XCTAssertEqual(
      defaults.dictionary(forKey: NativePreference.notificationLedger.key) as? [String: Double],
      ["alert": 100.0])
    XCTAssertNil(defaults.object(forKey: previousIdentity))
    XCTAssertNil(defaults.object(forKey: previousServer))
    XCTAssertNil(defaults.object(forKey: previousLedger))
  }
  func testNotificationLedgerPreservesDismissalsAndLogoutAcrossRollback() throws {
    let suite = "NotificationLedgerTests.\(UUID())"
    let defaults = try XCTUnwrap(UserDefaults(suiteName: suite))
    defer { defaults.removePersistentDomain(forName: suite) }

    let previousKey = "previous.notificationLedger.v1"
    NativePreference.saveNotificationLedger(["dismissed": 100.0], in: defaults)
    XCTAssertNil(defaults.object(forKey: previousKey))
    let rollbackLedger = ["dismissed": 100.0, "deliveredWhileRolledBack": 200.0]
    defaults.set(rollbackLedger, forKey: previousKey)
    NativePreference.migrate(in: defaults, domain: suite)
    XCTAssertEqual(NativePreference.loadNotificationLedger(in: defaults), rollbackLedger)
    XCTAssertEqual(
      defaults.dictionary(forKey: NativePreference.notificationLedger.key) as? [String: Double],
      rollbackLedger)

    defaults.set([String: Double](), forKey: previousKey)
    NativePreference.migrate(in: defaults, domain: suite)
    XCTAssertTrue(NativePreference.loadNotificationLedger(in: defaults).isEmpty)
  }
  func testOldRequestIDsAndSnoozesShareTheirCurrentLedgerIdentity() throws {
    let suite = "NotificationAddressTests.\(UUID())"
    let defaults = try XCTUnwrap(UserDefaults(suiteName: suite))
    defer { defaults.removePersistentDomain(forName: suite) }
    let current = notificationID("account", "event", "test", "occurrence")
    let previous = "previous." + current.dropFirst("personal-os.".count)
    XCTAssertEqual(canonicalNotificationID(previous), current)
    XCTAssertEqual(canonicalNotificationID(previous + ".snooze"), current + ".snooze")
    XCTAssertEqual(canonicalNotificationID(NotificationMaintenance.testIdentifier), NotificationMaintenance.testIdentifier)
    NativePreference.saveNotificationLedger([previous: 2, current: 1, previous + ".snooze": 3], in: defaults)
    XCTAssertEqual(NativePreference.loadNotificationLedger(in: defaults), [current: 2, current + ".snooze": 3])
  }
  func snapshot() -> NativeSnapshot {
    NativeSnapshot(
      schemaVersion: 1, serverUrl: "https://api.example.com", accountId: "a",
      generatedAt: "2026-09-08T16:00:00Z", timeZone: "America/New_York", tasks: [], reminders: [],
      events: [], financeSummary: "$100 remaining", stale: false)
  }
  func item(_ id: String, _ due: String?, completed: Bool = false) -> WorkItem {
    WorkItem(
      id: id, title: "Private title", dueAt: due, status: completed ? "completed" : "next",
      completedAt: completed ? "2026-09-08T10:00:00Z" : nil)
  }
  func testCalendarProviderSurvivesSnapshotRoundTrip() throws {
    var value = snapshot()
    value.events = [CalendarItem(id: "day", title: "All day",
      startsAt: "2026-07-14T00:00:00Z", endsAt: "2026-07-15T00:00:00Z",
      allDay: true, conferenceUrl: nil, calendarId: "work", provider: "google", status: "confirmed")]
    let data = try JSONEncoder().encode(value)
    let decoded = try JSONDecoder().decode(NativeSnapshot.self, from: data)
    XCTAssertEqual(decoded.events.first?.provider, "google")
    XCTAssertEqual(decoded.events.first?.startsAt, "2026-07-14T00:00:00Z")
  }
  func testTodaySurvivesAmbientHistoryLimit() {
    var s = snapshot()
    s.tasks = (0..<150).map { item("old-\($0)", "2026-09-01T12:00:00Z") }
    s.tasks.append(item("today", "2026-09-08T18:00:00Z"))
    let filtered = s.filtered(workspaces: ["tasks"], now: now)
    XCTAssertEqual(filtered.tasks.count, 100)
    XCTAssertEqual(filtered.dueToday(filtered.tasks, now: now).map(\.id), ["today"])
  }
  func testHostedRecordsKeepTheirNameAcrossTheMove() {
    XCTAssertEqual(
      recordIdentity("https://api.nohmi.xyz|a"), "https://nohmi-api.coopersully.me|a")
    XCTAssertEqual(
      recordIdentity("https://nohmi-api.coopersully.me|a"), "https://nohmi-api.coopersully.me|a")
    for other in ["https://custom.test|a", "https://api.nohmi.xyz.custom.test|a"] {
      XCTAssertEqual(recordIdentity(other), other)
    }
    let due = "2026-12-24T12:00:00Z"
    XCTAssertEqual(
      notificationID("https://api.nohmi.xyz|a", "task", "1", due),
      notificationID("https://nohmi-api.coopersully.me|a", "task", "1", due))
    XCTAssertNotEqual(
      notificationID("https://api.nohmi.xyz|a", "task", "1", due),
      notificationID("https://api.nohmi.xyz|b", "task", "1", due))
  }
  func testCanonicalServerIsolation() throws {
    XCTAssertEqual(try canonicalOrigin("https://API.EXAMPLE.com:443/"), "https://api.example.com")
    XCTAssertEqual(try canonicalOrigin("http://localhost:8787"), "http://localhost:8787")
    for raw in [
      "http://example.com", "https://me:password@example.com", "https://example.com/v1",
      "https://example.com?q=x", "file:///tmp",
    ] { XCTAssertThrowsError(try canonicalOrigin(raw)) }
  }
  func testTodayIncludesEarlierTodaySeparatelyFromOverdue() {
    var s = snapshot()
    s.reminders = [
      item("early", "2026-09-08T10:00:00Z"), item("previous", "2026-09-08T02:00:00Z"),
      item("later", "2026-09-08T23:00:00Z"), item("done", "2026-09-08T15:00:00Z", completed: true),
    ]
    XCTAssertEqual(s.dueToday(s.reminders, now: now).map(\.id), ["early", "later"])
    XCTAssertEqual(s.overdue(s.reminders, now: now).map(\.id), ["previous"])
  }
  func testTodayChecklistMergesKindsAndMarksOnlyMissedTaskDeadlinesLate() {
    var s = snapshot()
    s.tasks = [
      item("task-today", "2026-09-08T18:00:00Z"), item("task-missed", "2026-09-06T17:00:00Z"),
      item("task-done", "2026-09-08T12:00:00Z", completed: true), item("task-undated", nil),
    ]
    s.reminders = [
      item("reminder-today", "2026-09-08T10:00:00Z"),
      item("reminder-rolled", "2026-09-07T09:00:00Z"),
    ]
    let rows = s.todayChecklist(tasks: true, reminders: true, now: now)
    XCTAssertEqual(
      rows.map(\.id),
      ["reminder:reminder-today", "task:task-today", "task:task-missed", "reminder:reminder-rolled"])
    XCTAssertEqual(rows.filter(\.late).map(\.id), ["task:task-missed"])
    XCTAssertEqual(
      s.todayChecklist(tasks: false, reminders: true, now: now).map(\.id),
      ["reminder:reminder-today", "reminder:reminder-rolled"])
    s.tasks = []
    s.reminders = []
    XCTAssertTrue(s.todayChecklist(tasks: true, reminders: true, now: now).isEmpty)
  }
  func testPlannerFiltersAndBounds() {
    var s = snapshot()
    var p = NotificationPreferences()
    p.enabled = true
    s.tasks =
      [
        item("none", nil), item("done", "2026-09-08T17:00:00Z", completed: true),
        item("overdue", "2026-09-07T17:00:00Z"),
      ] + (0..<100).map { item("t\($0)", "2026-09-08T17:00:00Z") }
    let plan = AlertPlanner.plan(snapshot: s, preferences: p, now: now)
    XCTAssertEqual(plan.count, 48)
    XCTAssertTrue(plan.contains { $0.kind == "summary" })
    XCTAssertFalse(plan.contains { $0.materialID == "done" || $0.materialID == "none" })
    XCTAssertFalse(plan.contains { $0.title == "Private title" })
    p.enabled = false
    XCTAssertEqual(AlertPlanner.plan(snapshot: s, preferences: p, now: now), [])
  }
  func testIdentityAndOccurrenceChangeRequestID() {
    var s = snapshot()
    var p = NotificationPreferences()
    p.enabled = true
    s.tasks = [item("t", "2026-09-08T17:00:00Z")]
    let first = AlertPlanner.plan(snapshot: s, preferences: p, now: now)[0].identifier
    s.accountId = "b"
    XCTAssertNotEqual(first, AlertPlanner.plan(snapshot: s, preferences: p, now: now)[0].identifier)
    s.accountId = "a"
    s.tasks[0].dueAt = "2026-09-08T18:00:00Z"
    XCTAssertNotEqual(first, AlertPlanner.plan(snapshot: s, preferences: p, now: now)[0].identifier)
  }
  func testQuietHoursCrossMidnightAndDST() {
    var p = NotificationPreferences()
    p.quietStart = "22:00"
    p.quietEnd = "07:00"
    let c = snapshot().calendar
    XCTAssertEqual(
      AlertPlanner.afterQuietHours(parseDate("2026-09-09T03:00:00Z")!, preferences: p, calendar: c),
      parseDate("2026-09-09T11:00:00Z"))
    p.quietEnd = "02:30"
    XCTAssertEqual(
      AlertPlanner.afterQuietHours(parseDate("2026-03-08T06:00:00Z")!, preferences: p, calendar: c),
      parseDate("2026-03-08T07:00:00Z"))
    p.quietStart = "bad"
    XCTAssertEqual(AlertPlanner.afterQuietHours(now, preferences: p, calendar: c), now)
  }
  func testCalendarFilteringAndQuietExpiry() {
    var s = snapshot()
    var p = NotificationPreferences()
    p.enabled = true
    p.quietStart = "11:00"
    p.quietEnd = "14:00"
    s.events = [
      CalendarItem(
        id: "e", title: "Meeting", startsAt: "2026-09-08T16:05:00Z", endsAt: "2026-09-08T17:00:00Z",
        allDay: false, conferenceUrl: "https://meet.example.com/a", calendarId: "c",
        status: "confirmed")
    ]
    XCTAssertEqual(AlertPlanner.plan(snapshot: s, preferences: p, now: now), [])
    p.quietStart = nil
    XCTAssertEqual(AlertPlanner.plan(snapshot: s, preferences: p, now: now).count, 1)
    p.calendarIds = ["other"]
    XCTAssertEqual(AlertPlanner.plan(snapshot: s, preferences: p, now: now), [])
    p.calendarIds = []
    s.events[0].allDay = true
    XCTAssertEqual(AlertPlanner.plan(snapshot: s, preferences: p, now: now), [])
  }
  func testPrivacyAndNoFabricatedFinance() throws {
    var s = snapshot()
    s.tasks = [item("t", "2026-09-08T17:00:00Z")]
    let filtered = s.filtered(workspaces: ["reminders"])
    XCTAssertNil(filtered.financeSummary)
    XCTAssertEqual(filtered.tasks.count, 0)
    let json = String(decoding: try JSONEncoder().encode(filtered), as: UTF8.self)
    XCTAssertFalse(json.contains("Private title"))
    XCTAssertFalse(json.contains("$100"))
    XCTAssertFalse(json.contains("token"))
  }
  func testStaleSnapshotAndInvalidMeetingURL() {
    var s = snapshot()
    s.stale = true
    s.tasks = [item("t", "2026-09-08T17:00:00Z")]
    var p = NotificationPreferences()
    p.enabled = true
    XCTAssertEqual(AlertPlanner.plan(snapshot: s, preferences: p, now: now), [])
    XCTAssertNil(validMeetingURL("javascript:alert(1)"))
    XCTAssertNil(validMeetingURL("https://user:pass@example.com"))
    XCTAssertNotNil(validMeetingURL("https://meet.example.com"))
  }
  func testDisplayPositionClamping() {
    let frame = NSRect(x: -1920, y: 0, width: 1920, height: 1080)
    XCTAssertEqual(
      PetController.clamped(
        NSPoint(x: 2000, y: -30), to: frame, size: NSSize(width: 72, height: 72)),
      NSPoint(x: -72, y: 0))
  }
  func testEnabledPetDoesNotRequireAnAuthenticatedSnapshot() {
    XCTAssertTrue(petShouldBeVisible(enabled: true, hasSnapshot: false))
    XCTAssertFalse(petShouldBeVisible(enabled: false, hasSnapshot: true))
  }
  func testEventDeduplicationAcrossGroups() {
    var s = snapshot()
    let e = CalendarItem(
      id: "e", title: "Meeting", startsAt: "2026-09-08T16:05:00Z", endsAt: "2026-09-08T17:00:00Z",
      allDay: false, conferenceUrl: nil, calendarId: "c", status: "confirmed")
    s.events = [e, e]
    XCTAssertEqual(s.todayEvents(now: now).count, 1)
  }
  func testStaleNotificationIdentityAndRescheduledOccurrence() {
    var s = snapshot()
    var p = NotificationPreferences()
    p.enabled = true
    s.tasks = [item("t", "2026-09-08T17:00:00Z")]
    var info: [AnyHashable: Any] = [
      "serverUrl": s.serverUrl, "accountId": s.accountId, "kind": "task", "id": "t",
      "occurrence": "2026-09-08T17:00:00Z",
    ]
    XCTAssertTrue(NotificationEligibility.isCurrent(info, snapshot: s, preferences: p, now: now))
    info["accountId"] = "other"
    XCTAssertFalse(NotificationEligibility.isCurrent(info, snapshot: s, preferences: p, now: now))
    info["accountId"] = s.accountId
    s.tasks[0].dueAt = "2026-09-08T18:00:00Z"
    XCTAssertFalse(NotificationEligibility.isCurrent(info, snapshot: s, preferences: p, now: now))
    s.tasks[0].dueAt = "2026-09-08T17:00:00Z"
    s.tasks[0].status = "cancelled"
    XCTAssertFalse(NotificationEligibility.isCurrent(info, snapshot: s, preferences: p, now: now))
  }
  func testWidgetSelectionIsIndependentAndBackwardsCompatible() throws {
    let json =
      ##"{"serverUrl":"https://api.example.com","launchAtLogin":false,"petEnabled":false,"petColor":"#00aabb","petWorkspaces":["finances"],"notifications":{"enabled":false,"tasks":true,"reminders":true,"calendar":true,"mail":false,"advanceMinutes":10,"sound":true,"preview":false,"mailAccountIds":[],"calendarIds":[]}}"##
    let settings = try JSONDecoder().decode(NativeSettings.self, from: Data(json.utf8))
    XCTAssertNil(settings.widgetWorkspaces)
    XCTAssertEqual(settings.ambientWorkspaces, ["tasks", "reminders", "calendar"])
    let filtered = snapshot().filtered(workspaces: settings.ambientWorkspaces)
    XCTAssertNil(filtered.financeSummary)
    // Finances in the pet alone does not open the ambient gate the widgets and menu bar share.
    XCTAssertEqual(filtered.financesVisible, false)
    XCTAssertEqual(filtered.tasksVisible, true)
    XCTAssertEqual(snapshot().filtered(workspaces: ["calendar"]).tasksVisible, false)
    XCTAssertFalse(NativeSnapshot.financesVisible(in: settings.ambientWorkspaces))
    XCTAssertTrue(NativeSnapshot.financesVisible(in: ["tasks", "finances"]))
  }
}

// These tests use the production queue and filesystem lock; only the OS scheduler and
// Keychain calls are injected, allowing failures to land at exact suspension points.
@MainActor
private final class ControlledNotificationScheduler {
  var pending: [String: String] = [:]
  var continuations: [String: CheckedContinuation<Void, Error>] = [:]
  var started: ((String) -> Void)?
  var log: [String] = []
  func submit(_ request: UNNotificationRequest) async throws {
    let title = request.content.title
    log.append("start:\(title)")
    try await withCheckedThrowingContinuation { continuation in
      continuations[title] = continuation
      started?(title)
    }
    pending[request.identifier] = title
    log.append("accepted:\(title)")
  }
  func finish(_ title: String, failure: Bool = false) {
    let continuation = continuations.removeValue(forKey: title)!
    if failure {
      continuation.resume(throwing: NativeError.message("Injected scheduling failure"))
    } else {
      continuation.resume()
    }
  }
  func remove(_ ids: [String]) {
    for id in ids {
      pending.removeValue(forKey: id)
      log.append("remove:\(id)")
    }
  }
}

extension NativeTests {
  func temporaryStore() throws -> (URL, WidgetSnapshotFileStore) {
    let directory = FileManager.default.temporaryDirectory.appendingPathComponent(UUID().uuidString)
    try FileManager.default.createDirectory(at: directory, withIntermediateDirectories: true)
    addTeardownBlock { try FileManager.default.removeItem(at: directory) }
    return (directory, WidgetSnapshotFileStore(container: directory))
  }
  private func request(_ title: String, id: String = "same") -> UNNotificationRequest {
    let c = UNMutableNotificationContent()
    c.title = title
    return UNNotificationRequest(
      identifier: id, content: c,
      trigger: UNTimeIntervalNotificationTrigger(timeInterval: 60, repeats: false))
  }
  @MainActor
  func testInFlightOldAddCannotDeleteSameIDReplacementAfterClear() async {
    let scheduler = ControlledNotificationScheduler()
    let queue = NotificationDeliveryQueue(submit: scheduler.submit, remove: scheduler.remove)
    let oldStarted = expectation(description: "Old OS submission is in flight")
    let newStarted = expectation(description: "Replacement starts after stale cleanup")
    scheduler.started = { title in (title == "old" ? oldStarted : newStarted).fulfill() }
    var oldCompletionRan = false
    queue.enqueue(request("old")) { _ in oldCompletionRan = true }
    await fulfillment(of: [oldStarted], timeout: 2)
    queue.invalidate()
    scheduler.remove(["same"])
    queue.enqueue(request("new"))
    scheduler.finish("old")
    await fulfillment(of: [newStarted], timeout: 2)
    XCTAssertNil(scheduler.pending["same"])
    scheduler.finish("new")
    await queue.drain()
    XCTAssertEqual(scheduler.pending["same"], "new")
    XCTAssertFalse(oldCompletionRan)
    XCTAssertEqual(
      scheduler.log,
      ["start:old", "remove:same", "accepted:old", "remove:same", "start:new", "accepted:new"])
  }
  @MainActor
  func testStaleFailureAndSkippedSubmissionCannotEraseNewReceipt() async {
    let scheduler = ControlledNotificationScheduler()
    let queue = NotificationDeliveryQueue(submit: scheduler.submit, remove: scheduler.remove)
    let oldStarted = expectation(description: "Old submit")
    let replacementStarted = expectation(description: "Current submit")
    scheduler.started = { title in (title == "old" ? oldStarted : replacementStarted).fulfill() }
    var receipt = "new"
    queue.enqueue(request("old")) { _ in receipt = "erased by old failure" }
    await fulfillment(of: [oldStarted], timeout: 2)
    queue.enqueue(request("skipped")) { _ in receipt = "erased by skipped generation" }
    queue.invalidate()
    queue.enqueue(request("replacement"))
    scheduler.finish("old", failure: true)
    await fulfillment(of: [replacementStarted], timeout: 2)
    scheduler.finish("replacement")
    await queue.drain()
    XCTAssertEqual(receipt, "new")
    XCTAssertFalse(scheduler.log.contains("start:skipped"))
    XCTAssertEqual(scheduler.pending["same"], "replacement")
  }
  @MainActor
  func testQuietMailOutboxSurvivesFailedSummaryAndRetriesAfterReload() async throws {
    let (directory, _) = try temporaryStore()
    let url = directory.appendingPathComponent("outbox.json")
    let outbox = try MailDeliveryOutbox(url: url)
    for id in ["arrival-1", "arrival-2"] {
      try outbox.accept(
        PendingMailDelivery(
          arrivalID: id, requestID: "summary", server: "https://api.example.com",
          userID: "a", mailAccountID: "inbox", title: "New mail", path: "/mail", fireAt: now,
          createdAt: now, scheduledAt: nil))
    }
    let scheduler = ControlledNotificationScheduler()
    let queue = NotificationDeliveryQueue(submit: scheduler.submit, remove: scheduler.remove)
    let failedStart = expectation(description: "Summary scheduling attempt")
    scheduler.started = { _ in failedStart.fulfill() }
    queue.enqueue(request("attempt", id: "summary")) { result in
      if case .success = result {
        try! outbox.markScheduled(["arrival-1", "arrival-2"], at: self.now)
      }
    }
    await fulfillment(of: [failedStart], timeout: 2)
    scheduler.finish("attempt", failure: true)
    await queue.drain()
    let reloaded = try MailDeliveryOutbox(url: url)
    XCTAssertEqual(reloaded.receipts.count, 2)
    XCTAssertTrue(reloaded.receipts.values.allSatisfy { $0.scheduledAt == nil })
    let retryStart = expectation(description: "Durable summary retry")
    scheduler.started = { _ in retryStart.fulfill() }
    queue.enqueue(request("retry", id: "summary")) { result in
      if case .success = result {
        try! reloaded.markScheduled(["arrival-1", "arrival-2"], at: self.now)
      }
    }
    await fulfillment(of: [retryStart], timeout: 2)
    scheduler.finish("retry")
    await queue.drain()
    XCTAssertTrue(
      try MailDeliveryOutbox(url: url).receipts.values.allSatisfy { $0.scheduledAt != nil })
    XCTAssertEqual(scheduler.pending["summary"], "retry")
  }
  func testOutboxPrunesOtherIdentityAndScrubsDisabledPreviews() throws {
    let (directory, _) = try temporaryStore()
    let url = directory.appendingPathComponent("outbox.json")
    let outbox = try MailDeliveryOutbox(url: url)
    for (id, user, mailbox) in [
      ("keep", "a", "selected"), ("old-user", "b", "selected"), ("disabled", "a", "disabled"),
    ] {
      try outbox.accept(
        PendingMailDelivery(
          arrivalID: id, requestID: id, server: "https://api.example.com", userID: user,
          mailAccountID: mailbox, title: "Private subject", path: "/mail", fireAt: now,
          createdAt: now, scheduledAt: nil))
    }
    try outbox.prune(identity: snapshot().identity, accountIDs: ["selected"], preview: false)
    let restored = try MailDeliveryOutbox(url: url)
    XCTAssertEqual(Set(restored.receipts.keys), ["keep"])
    XCTAssertEqual(restored.receipts["keep"]?.title, "New mail")
    XCTAssertNil(restored.receipts["keep"]?.scheduledAt)
  }
  func testOutboxPersistenceFailureDoesNotAcknowledgeArrival() throws {
    let (directory, _) = try temporaryStore()
    let notDirectory = directory.appendingPathComponent("file")
    try Data("block".utf8).write(to: notDirectory)
    let outbox = try MailDeliveryOutbox(url: notDirectory.appendingPathComponent("outbox.json"))
    let receipt = PendingMailDelivery(
      arrivalID: "a", requestID: "r", server: "https://api.example.com",
      userID: "u", mailAccountID: "m", title: "New mail", path: "/mail", fireAt: now,
      createdAt: now, scheduledAt: nil)
    XCTAssertThrowsError(try outbox.accept(receipt))
    XCTAssertTrue(outbox.receipts.isEmpty)
  }
  func testOldWidgetCacheIsRetainedUntilAuthenticatedReplacementOrLogout() throws {
    let (directory, store) = try temporaryStore()
    let previous = directory.appendingPathComponent("previous-widget-v1.json")
    let original = snapshot()
    let previousData = try JSONEncoder().encode(original)
    try previousData.write(to: previous)

    XCTAssertNil(store.read())
    XCTAssertEqual(try Data(contentsOf: previous), previousData)
    var replacement = original
    replacement.accountId = "replacement"
    try store.write(replacement)
    XCTAssertEqual(store.read()?.identity, replacement.identity)
    XCTAssertFalse(FileManager.default.fileExists(atPath: previous.path))

    // Both versions may exist while an earlier widget process is shutting down.
    try previousData.write(to: previous)
    try store.clear()
    XCTAssertNil(store.read())
    XCTAssertFalse(FileManager.default.fileExists(atPath: previous.path))
  }
  func testWidgetSessionMigrationVerifiesCurrentCredentialBeforeRetiringPrevious() throws {
    var old: String? = "previous"
    var current: String?
    XCTAssertThrowsError(try SessionKeychain.migrateCredential(
      readCurrent: { current }, readPrevious: { old }, writeCurrent: { _ in },
      removePrevious: { old = nil }))
    XCTAssertEqual(old, "previous")

    XCTAssertEqual(try SessionKeychain.migrateCredential(
      readCurrent: { current }, readPrevious: { old }, writeCurrent: { current = $0 },
      removePrevious: { old = nil }), "previous")
    XCTAssertNil(old)

    old = "older-widget"
    XCTAssertEqual(try SessionKeychain.migrateCredential(
      readCurrent: { current }, readPrevious: { old }, writeCurrent: { current = $0 },
      removePrevious: { old = nil }), "previous")
    XCTAssertEqual(old, "older-widget")
  }
  func testLatePreviousWidgetOperationCannotClearCurrentStorage() throws {
    let (directory, store) = try temporaryStore()
    let oldSnapshot = directory.appendingPathComponent("personal-os-widget-v1.json")
    let oldLock = directory.appendingPathComponent("previous-widget.lock")
    let previousToken = "previous-token"
    let currentToken = "replacement-token"
    var oldCredential: String? = previousToken
    var newCredential: String? = currentToken
    let original = snapshot()
    var replacement = original
    replacement.accountId = "replacement"

    try store.write(replacement)
    // An older WidgetKit process creates its lock late and revokes its own version's state.
    try Data().write(to: oldLock)
    try JSONEncoder().encode(original).write(to: oldSnapshot)
    oldCredential = nil
    try FileManager.default.removeItem(at: oldSnapshot)

    XCTAssertNil(oldCredential)
    XCTAssertEqual(try store.invalidateRevokedSession(
      identity: original.identity, rejectedToken: previousToken,
      readCredential: { newCredential }, deleteCredential: { newCredential = nil }), false)
    XCTAssertEqual(newCredential, currentToken)
    XCTAssertEqual(store.read()?.identity, replacement.identity)
  }
  func testLogoutDrainsAnOldWidgetWriteThatAlreadyReadItsSnapshot() throws {
    let (directory, store) = try temporaryStore()
    let priorCache = directory.appendingPathComponent("personal-os-widget-v1.json")
    let priorLock = directory.appendingPathComponent("previous-widget.lock")
    try store.write(snapshot())
    try JSONEncoder().encode(snapshot()).write(to: priorCache)

    let oldRead = expectation(description: "older widget read while holding its lock")
    let oldWrote = expectation(description: "older widget tried to write its pre-logout data")
    let logoutFinished = expectation(description: "logout finished after the old reader drained")
    DispatchQueue.global().async {
      let descriptor = Darwin.open(priorLock.path, O_CREAT | O_RDWR, 0o600)
      guard descriptor >= 0 else { return XCTFail("could not create test predecessor lock") }
      defer { Darwin.close(descriptor) }
      guard flock(descriptor, LOCK_EX) == 0 else { return XCTFail("could not acquire test predecessor lock") }
      defer { flock(descriptor, LOCK_UN) }
      guard let earlier = try? Data(contentsOf: priorCache) else { return XCTFail("missing old test snapshot") }
      oldRead.fulfill()
      for _ in 0..<100 where FileManager.default.fileExists(atPath: priorCache.path) {
        Thread.sleep(forTimeInterval: 0.01)
      }
      XCTAssertFalse(FileManager.default.fileExists(atPath: priorCache.path))
      do {
        try earlier.write(to: priorCache, options: .atomic)
        oldWrote.fulfill()
      } catch { XCTFail(error.localizedDescription) }
    }
    wait(for: [oldRead], timeout: 2)
    DispatchQueue.global().async {
      do {
        try store.clear()
        logoutFinished.fulfill()
      } catch { XCTFail(error.localizedDescription) }
    }
    wait(for: [oldWrote, logoutFinished], timeout: 3, enforceOrder: true)
    XCTAssertFalse(FileManager.default.fileExists(atPath: priorCache.path))
    XCTAssertNil(store.read())
  }
  func testRevokedWidgetSessionDoesNotClearReplacementAccountOrToken() throws {
    let (_, store) = try temporaryStore()
    let original = snapshot()
    var replacement = original
    replacement.accountId = "new-account"
    try store.write(replacement)
    var credential = "new-token"
    XCTAssertFalse(
      try store.invalidateRevokedSession(
        identity: original.identity, rejectedToken: "old-token",
        readCredential: { credential }, deleteCredential: { credential = "" }))
    XCTAssertEqual(store.read()?.identity, replacement.identity)
    try store.write(original)
    XCTAssertFalse(
      try store.invalidateRevokedSession(
        identity: original.identity, rejectedToken: "old-token",
        readCredential: { credential }, deleteCredential: { credential = "" }))
    XCTAssertEqual(store.read()?.identity, original.identity)
    credential = "old-token"
    XCTAssertTrue(
      try store.invalidateRevokedSession(
        identity: original.identity, rejectedToken: "old-token",
        readCredential: { credential }, deleteCredential: { credential = "" }))
    XCTAssertNil(store.read())
    XCTAssertEqual(credential, "")
  }
  func testSharedLockSerializesRevocationBeforeNewLoginAndSnapshot() async throws {
    let (_, store) = try temporaryStore()
    let original = snapshot()
    var replacement = original
    replacement.accountId = "replacement"
    try store.write(original)
    let revocationLocked = expectation(description: "Revocation owns shared lock")
    let revocationDone = expectation(description: "Revocation finished")
    let loginDone = expectation(description: "New login writes after revocation")
    let loginAttempted = expectation(description: "New login attempts the occupied lock")
    let writerEnteredLock = DispatchSemaphore(value: 0)
    let resumeRevocation = DispatchSemaphore(value: 0)
    var token = "old"
    DispatchQueue.global().async {
      do {
        try store.invalidateRevokedSession(
          identity: original.identity, rejectedToken: "old",
          readCredential: {
            revocationLocked.fulfill()
            _ = resumeRevocation.wait(timeout: .now() + 3)
            return token
          }, deleteCredential: { token = "" })
      } catch { XCTFail("Revocation failed: \(error)") }
      revocationDone.fulfill()
    }
    await fulfillment(of: [revocationLocked], timeout: 2)
    DispatchQueue.global().async {
      loginAttempted.fulfill()
      do {
        try store.locked {
          writerEnteredLock.signal()
          token = "new"
        }
        try store.write(replacement)
      } catch { XCTFail("Replacement login failed: \(error)") }
      loginDone.fulfill()
    }
    await fulfillment(of: [loginAttempted], timeout: 2)
    XCTAssertEqual(writerEnteredLock.wait(timeout: .now() + 0.05), .timedOut)
    resumeRevocation.signal()
    await fulfillment(of: [revocationDone, loginDone], timeout: 3)
    XCTAssertEqual(token, "new")
    XCTAssertEqual(store.read()?.identity, replacement.identity)
  }
  func testColdResponseQueueCannotResurrectAfterLogoutAndSameAccountLogin() {
    var queue = DeferredNotificationResponses<String>()
    let oldGeneration = queue.generation
    XCTAssertTrue(queue.append("complete task"))
    queue.clear(preservingColdResponses: true)
    XCTAssertEqual(queue.values, ["complete task"])
    XCTAssertEqual(queue.generation, oldGeneration)
    queue.clear()
    XCTAssertFalse(queue.append("late old callback"))
    XCTAssertEqual(queue.takeAfterAuthentication(), [])
    XCTAssertNotEqual(oldGeneration, queue.generation)
    XCTAssertTrue(queue.append("new authenticated action"))
    XCTAssertEqual(queue.takeAfterAuthentication(), ["new authenticated action"])
  }
  func testNotificationCategoryRegistrationKeepsActionsOnlyForReferencedPreviousCategories() {
    let prior = UNNotificationCategory(
      identifier: "previous.task",
      actions: [UNNotificationAction(identifier: "complete", title: "Complete", options: [])],
      intentIdentifiers: [])
    let expired = UNNotificationCategory(
      identifier: "previous.mail", actions: [], intentIdentifiers: [])
    let content = UNMutableNotificationContent()
    content.categoryIdentifier = prior.identifier
    let request = UNNotificationRequest(identifier: "pending", content: content, trigger: nil)

    let registered = NotificationCategories.registration(existing: [prior, expired], requests: [request])
    XCTAssertEqual(registered.first { $0.identifier == prior.identifier }?.actions.map(\.identifier), ["complete"])
    XCTAssertFalse(registered.contains(expired))
    let task = registered.first { $0.identifier == "personal-os.task" }
    XCTAssertEqual(task?.actions.map(\.identifier), ["open", "complete", "snooze"])
  }
  func testStalePendingRequestsHonorSelectionPrivacyAndQuietHourChanges() {
    var s = snapshot()
    s.stale = true
    s.tasks = [item("t", "2026-09-08T17:00:00Z")]
    var p = NotificationPreferences()
    p.enabled = true
    p.sound = false
    p.quietStart = "12:00"
    p.quietEnd = "14:00"
    let content = UNMutableNotificationContent()
    content.title = "Private title"
    content.sound = .default
    content.userInfo = [
      "serverUrl": s.serverUrl, "accountId": s.accountId, "kind": "task", "id": "t",
      "occurrence": "2026-09-08T17:00:00Z",
    ]
    let request = UNNotificationRequest(
      identifier: "task", content: content,
      trigger: UNTimeIntervalNotificationTrigger(timeInterval: 60, repeats: false))
    let refreshed = PendingNotificationPolicy.refreshed(
      request, snapshot: s, preferences: p, now: now)
    XCTAssertNil(refreshed?.content.sound)
    XCTAssertEqual(refreshed?.content.categoryIdentifier, "personal-os.task")
    XCTAssertEqual(refreshed?.content.title, "Due item in nohmi")
    XCTAssertEqual((refreshed?.trigger as? UNTimeIntervalNotificationTrigger)?.timeInterval, 7200)
    p.tasks = false
    XCTAssertNil(
      PendingNotificationPolicy.refreshed(request, snapshot: s, preferences: p, now: now))
    p.tasks = true
    s.accountId = "other"
    XCTAssertNil(
      PendingNotificationPolicy.refreshed(request, snapshot: s, preferences: p, now: now))
  }
  func testStaleReconciliationCannotRewriteManagedFallback() {
    var s = snapshot(); s.stale = true
    s.tasks = [item("t", "2026-09-08T17:00:00Z")]
    var p = NotificationPreferences(); p.enabled = true
    let content = UNMutableNotificationContent()
    content.userInfo = ["serverUrl": s.serverUrl, "accountId": s.accountId,
      "kind": "task", "id": "t", "occurrence": "2026-09-08T17:00:00Z"]
    let request = UNNotificationRequest(identifier: "fallback", content: content,
      trigger: UNTimeIntervalNotificationTrigger(timeInterval: 7, repeats: false))
    XCTAssertNil(PendingNotificationPolicy.refreshed(request, snapshot: s, preferences: p,
      now: now, managedIDs: ["fallback"]))
    XCTAssertEqual((request.trigger as? UNTimeIntervalNotificationTrigger)?.timeInterval, 7)
  }
  func testStaleMeetingPendingIsRemovedWhenQuietHoursOutlastMeeting() {
    var s = snapshot()
    s.stale = true
    s.events = [
      CalendarItem(
        id: "e", title: "Meeting", startsAt: "2026-09-08T16:30:00Z", endsAt: "2026-09-08T17:00:00Z",
        allDay: false, conferenceUrl: nil, calendarId: "selected", status: "confirmed")
    ]
    var p = NotificationPreferences()
    p.enabled = true
    let c = UNMutableNotificationContent()
    c.userInfo = [
      "serverUrl": s.serverUrl, "accountId": s.accountId,
      "kind": "event", "id": "e", "occurrence": "2026-09-08T16:30:00Z",
    ]
    let request = UNNotificationRequest(identifier: "e", content: c, trigger: nil)
    XCTAssertNotNil(
      PendingNotificationPolicy.refreshed(request, snapshot: s, preferences: p, now: now))
    p.calendarIds = ["other"]
    XCTAssertNil(
      PendingNotificationPolicy.refreshed(request, snapshot: s, preferences: p, now: now))
    p.calendarIds = []
    p.quietStart = "12:00"
    p.quietEnd = "14:00"
    XCTAssertNil(
      PendingNotificationPolicy.refreshed(request, snapshot: s, preferences: p, now: now))
  }
}

extension NativeTests {
  func testMaintenanceKeepsManualTestsWithoutPreservingObsoleteAlerts() {
    let manual = request("Test", id: NotificationMaintenance.testIdentifier)
    let obsolete = request("Old task", id: "old-task")
    let current = request("Current task", id: "current-task")
    XCTAssertEqual(
      NotificationMaintenance.removableIdentifiers([manual, obsolete, current], keeping: { $0.identifier == "current-task" }),
      ["old-task"])
    // Privacy changes remove even current scheduled alerts, but preserve manual tests.
    XCTAssertEqual(
      NotificationMaintenance.removableIdentifiers([manual, obsolete, current], keeping: { _ in false }),
      ["old-task", "current-task"])
    // Even with scheduled notifications disabled, a user-triggered test stays visible.
    XCTAssertEqual(
      NotificationMaintenance.removableIdentifiers([manual, obsolete], keeping: { _ in false }),
      ["old-task"])
  }
}

extension NativeTests {
  @MainActor
  func testOrdinaryHandoffRevokesAnInFlightPrivateSubmissionAfterPolicyChange() async {
    let scheduler = ControlledNotificationScheduler()
    let queue = NotificationDeliveryQueue(submit: scheduler.submit, remove: scheduler.remove)
    let policy = NotificationHandoffPolicy()
    var preferences = NotificationPreferences(); preferences.enabled = true; preferences.preview = true
    policy.update(preferences)
    let expected = policy.generation
    let submitted = expectation(description: "Private handoff submitted")
    scheduler.started = { _ in submitted.fulfill() }
    queue.enqueue(request("private"), currency: { policy.generation == expected })
    await fulfillment(of: [submitted], timeout: 2)
    preferences.preview = false; preferences.tasks = false
    policy.update(preferences)
    scheduler.finish("private")
    await queue.drain()
    XCTAssertNil(scheduler.pending["same"])
  }
  @MainActor
  func testActiveFallbackSurvivesOrdinaryReconcileButNotOwnerRevocation() async {
    let scheduler = ControlledNotificationScheduler()
    let queue = NotificationDeliveryQueue(submit: scheduler.submit, remove: scheduler.remove)
    var ownerCurrent = true
    let accepted = expectation(description: "Active fallback submitted")
    scheduler.started = { _ in accepted.fulfill() }
    queue.enqueue(request("active"), currency: { ownerCurrent })
    await fulfillment(of: [accepted], timeout: 2)
    queue.invalidate()
    scheduler.finish("active")
    await queue.drain()
    XCTAssertEqual(scheduler.pending["same"], "active")
    ownerCurrent = false
    queue.enqueue(request("revoked"), currency: { ownerCurrent })
    await queue.drain()
    XCTAssertEqual(scheduler.pending["same"], "active")
  }
}
