import XCTest

@testable import PersonalOsNative

final class TodayChecklistRequestTests: XCTestCase {
  private let now = parseDate("2026-09-08T15:00:00Z")!
  private let stamp = "2026-09-08T15:00:00Z"
  private var owner: String? = "A"
  private var cache: TodayChecklistCache!
  private let credentials = MailWidgetCredentials(origin: "https://example.invalid", token: "test")
  private var requests: [URLRequest] = []
  private var loader: TodayChecklistLoader!

  override func setUpWithError() throws {
    let directory = FileManager.default.temporaryDirectory.appendingPathComponent(UUID().uuidString)
    try FileManager.default.createDirectory(at: directory, withIntermediateDirectories: true)
    cache = TodayChecklistCache(container: directory)
    loader = TodayChecklistLoader(
      identity: { [unowned self] in owner },
      access: { [unowned self] captured in
        XCTAssertEqual(captured, owner)
        return .signedIn(credentials)
      }, cache: cache,
      send: { [unowned self] request, _ in
        requests.append(request)
        return response(request, 200)
      })
  }

  override func tearDownWithError() throws {
    try FileManager.default.removeItem(at: cache.container)
  }

  private func response(
    _ request: URLRequest, _ code: Int,
    _ body: String = #"{"items":[],"total":0,"nextCursor":null}"#
  ) -> (Data, HTTPURLResponse) {
    (
      Data(body.utf8),
      HTTPURLResponse(
        url: request.url!, statusCode: code,
        httpVersion: nil, headerFields: nil)!
    )
  }

  private func seed(_ identity: String = "A") throws -> TodayChecklistSnapshot {
    let snapshot = TodayChecklistSnapshot(
      version: 1, generatedAt: stamp,
      items: [
        .init(id: "task", kind: .task, title: "private", dueAt: stamp, revision: 3),
        .init(id: "reminder", kind: .reminder, title: "private", dueAt: stamp, updatedAt: stamp),
      ])
    try cache.write(snapshot, identity: identity)
    return snapshot
  }

  private func expect(
    _ failure: TodayChecklistLoader.Failure,
    _ operation: () async throws -> Void
  ) async {
    do {
      try await operation()
      XCTFail("Unexpected success")
    } catch {
      XCTAssertEqual(error as? TodayChecklistLoader.Failure, failure)
    }
  }

  func testSwitchDuringTimeoutOrSuccessDoesNotPublishPreviousAccount() async throws {
    for timeout in [true, false] {
      owner = "A"
      _ = try seed()
      loader.send = { [unowned self] request, _ in
        owner = "B"
        if timeout { throw URLError(.timedOut) }
        return response(request, 200)
      }
      await expect(.signedOut) { _ = try await self.loader.load(now: self.now) }
      XCTAssertNil(cache.read(identity: "B"))
    }
  }

  func testSwitchDuringAccessRejectsLockedAndSignedInResults() async throws {
    _ = try seed()
    for locked in [true, false] {
      owner = "A"
      loader.access = { [unowned self] captured in
        XCTAssertEqual(captured, "A")
        owner = "B"
        return locked ? .locked : .signedIn(credentials)
      }
      await expect(.signedOut) { _ = try await self.loader.load(now: self.now) }
    }
    XCTAssertTrue(requests.isEmpty)
  }

  func testLockAndTimeoutExposeOnlyCountAndSignOutClearsCache() async throws {
    _ = try seed()
    loader.send = { _, _ in throw URLError(.timedOut) }
    guard case .count(2) = try await loader.load(now: now) else { return XCTFail() }
    loader.access = { _ in .locked }
    guard case .count(2) = try await loader.load(now: now) else { return XCTFail() }
    owner = nil
    await expect(.signedOut) { _ = try await self.loader.load() }
    XCTAssertNil(cache.read(identity: "A"))
    owner = "A"
    await expect(.locked) { _ = try await self.loader.load() }
  }

  func testUnauthorizedReadAndCompletionInvalidateCache() async throws {
    loader.send = { [unowned self] request, _ in response(request, 401) }
    _ = try seed()
    await expect(.signedOut) { _ = try await self.loader.load() }
    XCTAssertNil(cache.read(identity: "A"))
    let snapshot = try seed()
    await expect(.signedOut) {
      try await self.loader.complete(id: "task", kind: .task, generation: snapshot.generation)
    }
    XCTAssertNil(cache.read(identity: "A"))
  }

  func testLateRefusalCannotClearNextAccount() async throws {
    _ = try seed()
    loader.send = { [unowned self] request, _ in
      owner = "B"
      _ = try seed("B")
      return response(request, 401)
    }
    await expect(.signedOut) { _ = try await self.loader.load() }
    XCTAssertNotNil(cache.read(identity: "B"))
  }

  func testButtonFromPreviousAccountOrReplacedSnapshotNeverSends() async throws {
    let old = try seed()
    for current in ["B", "A"] {
      owner = current
      _ = try seed(current)
      await expect(.stale) {
        try await self.loader.complete(id: "task", kind: .task, generation: old.generation)
      }
    }
    XCTAssertTrue(requests.isEmpty)
  }

  func testCompletionGuardsBothRevisionsAndRejectsReplay() async throws {
    let snapshot = try seed()
    try await loader.complete(id: "task", kind: .task, generation: snapshot.generation)
    await expect(.stale) {
      try await self.loader.complete(id: "task", kind: .task, generation: snapshot.generation)
    }
    try await loader.complete(id: "reminder", kind: .reminder, generation: snapshot.generation)
    XCTAssertEqual(
      requests.map { $0.url?.path }, ["/v1/tasks/task/complete", "/v1/reminders/reminder/complete"])
    XCTAssertEqual(requests.map(\.httpMethod), ["POST", "POST"])
    let bodies = try requests.map {
      try JSONSerialization.jsonObject(with: $0.httpBody!) as! NSDictionary
    }
    XCTAssertEqual(bodies[0], ["expectedRevision": 3])
    XCTAssertEqual(bodies[1], ["completed": true, "expectedUpdatedAt": stamp])
    XCTAssertEqual(cache.read(identity: "A")?.items, [])
  }

  func testOverlappingIntentCannotPostTwiceAndFailureAllowsRetry() async throws {
    let snapshot = try seed()
    let second = try XCTUnwrap(loader)
    loader.send = { [unowned self] request, _ in
      requests.append(request)
      // The second widget instance runs before the first response arrives.
      await expect(.pending) {
        try await second.complete(id: "task", kind: .task, generation: snapshot.generation)
      }
      return response(request, 503)
    }
    await expect(.unavailable) {
      try await self.loader.complete(id: "task", kind: .task, generation: snapshot.generation)
    }
    XCTAssertEqual(requests.count, 1)
    XCTAssertEqual(cache.read(identity: "A"), snapshot)
    try await second.complete(id: "task", kind: .task, generation: snapshot.generation)
    XCTAssertEqual(requests.count, 2)
    XCTAssertEqual(cache.read(identity: "A")?.items.map(\.id), ["reminder"])
  }

  func testDifferentRowsCanFinishWhileAnotherCheckOffIsPending() async throws {
    let snapshot = try seed()
    let other = try XCTUnwrap(loader)
    loader.send = { [unowned self] request, _ in
      requests.append(request)
      try await other.complete(id: "reminder", kind: .reminder, generation: snapshot.generation)
      return response(request, 200)
    }
    try await loader.complete(id: "task", kind: .task, generation: snapshot.generation)
    XCTAssertEqual(requests.count, 2)
    XCTAssertEqual(cache.read(identity: "A")?.items, [])
  }

  func testRefreshStartedBeforeCheckOffCannotRestoreCompletedItem() async throws {
    let snapshot = try seed()
    let intent = try XCTUnwrap(loader)
    loader.send = { [unowned self] request, _ in
      if request.url?.query?.contains("scheduledAfter") == true {
        try await intent.complete(id: "task", kind: .task, generation: snapshot.generation)
        return response(request, 200)
      }
      return response(
        request, 200,
        #"{"items":[{"kind":"task","record":{"id":"task","title":"private","dueAt":"2026-09-08T15:00:00Z","revision":3}}],"total":1}"#
      )
    }
    guard case .ready(let current, _) = try await loader.load(now: now) else { return XCTFail() }
    XCTAssertEqual(current.items.map(\.id), ["reminder"])
    XCTAssertEqual(cache.read(identity: "A"), current)
    await expect(.stale) {
      try await intent.complete(id: "task", kind: .task, generation: current.generation)
    }
    XCTAssertEqual(requests.count, 1)
  }

  func testCheckOffAcrossRefreshRemovesOnlyTheAcknowledgedRevision() async throws {
    for changed in [false, true] {
      let snapshot = try seed()
      var refreshed = snapshot
      refreshed.generation = UUID().uuidString
      refreshed.items[1].title = "edited reminder"
      if changed { refreshed.items[0].revision = 4 }
      loader.send = { [unowned self] request, _ in
        try cache.write(refreshed, identity: "A")
        return response(request, 200)
      }
      try await loader.complete(id: "task", kind: .task, generation: snapshot.generation)
      let expected = changed ? refreshed : refreshed.removing(id: "task", kind: .task)
      XCTAssertEqual(cache.read(identity: "A"), expected)
    }
  }

  func testSignOutBeforeOrDuringCheckOffInvalidatesButtons() async throws {
    enum Timing { case before, duringSuccess, duringTimeout }
    for timing in [Timing.before, .duringSuccess, .duringTimeout] {
      owner = "A"
      let snapshot = try seed()
      if timing == .before { owner = nil }
      loader.send = { [unowned self] request, _ in
        requests.append(request)
        owner = nil
        if timing == .duringTimeout { throw URLError(.timedOut) }
        return response(request, 200)
      }
      await expect(.signedOut) {
        try await self.loader.complete(id: "task", kind: .task, generation: snapshot.generation)
      }
      XCTAssertNil(cache.read(identity: "A"))
    }
    XCTAssertEqual(requests.count, 2)
  }

  func testSameItemInNextSessionIsIndependentOfPendingWrite() async throws {
    let snapshot = try seed()
    let next = try XCTUnwrap(loader)
    loader.send = { [unowned self] request, _ in
      owner = "B"
      let other = try seed("B")
      try await next.complete(id: "task", kind: .task, generation: other.generation)
      return response(request, 200)
    }
    await expect(.signedOut) {
      try await self.loader.complete(id: "task", kind: .task, generation: snapshot.generation)
    }
    XCTAssertEqual(requests.count, 1)
    XCTAssertEqual(cache.read(identity: "B")?.items.map(\.id), ["reminder"])
  }

  func testLateRefreshCannotRepopulateRefusedSession() async throws {
    let snapshot = try seed()
    var intent = try XCTUnwrap(loader)
    intent.send = { [unowned self] request, _ in response(request, 401) }
    loader.send = { [unowned self] request, _ in
      if request.url?.query?.contains("scheduledAfter") == true {
        await expect(.signedOut) {
          try await intent.complete(id: "task", kind: .task, generation: snapshot.generation)
        }
      }
      return response(request, 200)
    }
    await expect(.unavailable) { _ = try await self.loader.load(now: self.now) }
    XCTAssertNil(cache.read(identity: "A"))
  }

  func testMismatchedKeychainNeverShowsCachedCountOrSends() async throws {
    let marker = MailWidgetIdentity.marker(origin: credentials.origin, token: "previous")
    owner = marker
    let snapshot = try seed(marker)
    let other = try JSONEncoder().encode(["origin": credentials.origin, "token": "new"])
    loader.access = { captured in
      MailWidgetIdentity.access(.found(other), expecting: captured, normalize: { $0 })
    }
    await expect(.unavailable) { _ = try await self.loader.load(now: self.now) }
    await expect(.unavailable) {
      try await self.loader.complete(id: "task", kind: .task, generation: snapshot.generation)
    }
    XCTAssertTrue(requests.isEmpty)
  }

  func testSessionLostDuringTimeoutCannotFallBackToCount() async throws {
    _ = try seed()
    var signedOut = false
    loader.access = { [unowned self] _ in signedOut ? .signedOut : .signedIn(credentials) }
    loader.send = { _, _ in
      signedOut = true
      throw URLError(.timedOut)
    }
    await expect(.signedOut) { _ = try await self.loader.load(now: self.now) }
    XCTAssertNil(cache.read(identity: "A"))
  }

  func testConflictDoesNotRemoveItemAndSwitchCannotPatchNextAccount() async throws {
    let snapshot = try seed()
    loader.send = { [unowned self] request, _ in response(request, 409) }
    await expect(.unavailable) {
      try await self.loader.complete(id: "task", kind: .task, generation: snapshot.generation)
    }
    XCTAssertEqual(cache.read(identity: "A"), snapshot)
    loader.send = { [unowned self] request, _ in
      owner = "B"
      _ = try seed("B")
      return response(request, 200)
    }
    await expect(.signedOut) {
      try await self.loader.complete(id: "task", kind: .task, generation: snapshot.generation)
    }
    XCTAssertEqual(cache.read(identity: "B")?.items.count, 2)
  }

  func testPersonalWorkspacePagesIncludeAssignedAndReservedWork() async throws {
    loader.send = { [unowned self] request, _ in
      XCTAssertEqual(request.url?.path, "/v1/task-workspace")
      let query = URLComponents(url: request.url!, resolvingAgainstBaseURL: false)!.queryItems!
      if query.contains(URLQueryItem(name: "view", value: "history")) {
        return response(request, 200)
      }
      XCTAssertTrue(query.contains(URLQueryItem(name: "view", value: "all")))
      XCTAssertTrue(query.contains(URLQueryItem(name: "status", value: "open")))
      if query.contains(where: { $0.name == "scheduledAfter" }) {
        return response(
          request, 200,
          #"{"items":[{"kind":"task","record":{"id":"r","title":"reserved","scheduledAt":"2026-09-08T11:00:00Z","revision":1}}],"total":1}"#
        )
      }
      if query.contains(URLQueryItem(name: "cursor", value: "next")) {
        return response(
          request, 200,
          #"{"items":[{"kind":"reminder","record":{"id":"b","title":"earlier","dueAt":"2026-09-07T09:00:00Z","updatedAt":"2026-09-07T09:00:00Z"}}],"total":2}"#
        )
      }
      return response(
        request, 200,
        #"{"items":[{"kind":"task","record":{"id":"a","title":"assigned","dueAt":"2026-09-08T14:00:00Z","revision":3}}],"total":2,"nextCursor":"next"}"#
      )
    }
    var calendar = Calendar(identifier: .gregorian)
    calendar.timeZone = TimeZone(identifier: "UTC")!
    guard case .ready(let snapshot, true) = try await loader.load(now: now, calendar: calendar)
    else { return XCTFail() }
    XCTAssertEqual(
      snapshot.rows(now: now, calendar: calendar).map(\.id), ["task:r", "task:a", "reminder:b"])
    XCTAssertEqual(cache.read(identity: "A"), snapshot)
  }

  private func history(_ body: String, status: Int = 200) {
    loader.send = { [unowned self] request, _ in
      request.url!.query!.contains("view=history")
        ? response(request, status, body) : response(request, 200)
    }
  }
  private var utc: Calendar {
    var calendar = Calendar(identifier: .gregorian)
    calendar.timeZone = TimeZone(identifier: "UTC")!
    return calendar
  }

  func testCountsOnlyTodaysFinishedWork() async throws {
    func row(_ kind: String, _ record: String, at: String = "2026-09-08T12:00:00Z") -> String {
      #"{"kind":"\#(kind)","record":{\#(record)},"relevantAt":"\#(at)"}"#
    }
    let done = #""completedAt":"2026-09-08T12:00:00Z","lifecycle":"completed""#
    let rows = [
      row("task", done + #","dueAt":"2026-09-08T14:00:00Z""#),
      row("task", done + #","workDay":"2026-09-07""#),
      row("reminder", #""completedAt":"2026-09-08T09:00:00Z","dueAt":"2026-09-06T09:00:00Z""#),
      // Not today's: planned later, undated, someone else's, cancelled, or finished yesterday.
      row("task", done + #","dueAt":"2026-09-20T14:00:00Z""#), row("task", done),
      row("task", done + #","dueAt":"2026-09-08T14:00:00Z","assigneeUserId":"u""#),
      row(
        "task",
        #""completedAt":"2026-09-08T12:00:00Z","lifecycle":"cancelled","workDay":"2026-09-08""#),
      row(
        "task",
        #""completedAt":"2026-09-07T12:00:00Z","lifecycle":"completed","workDay":"2026-09-07""#,
        at: "2026-09-07T12:00:00Z"),
    ].joined(separator: ",")
    history(#"{"items":[\#(rows)],"nextCursor":"older"}"#)
    guard case .ready(let snapshot, true) = try await loader.load(now: now, calendar: utc)
    else { return XCTFail() }
    XCTAssertEqual(snapshot.finishedToday, 3)
    XCTAssertEqual(snapshot.finished(now: now, calendar: utc), 3)
    XCTAssertNil(snapshot.finished(now: now.addingTimeInterval(86400), calendar: utc))
  }

  func testAFinishedCountThatCantBeProvenIsLeftOut() async throws {
    let today = #"{"kind":"task","record":{},"relevantAt":"2026-09-08T12:00:00Z"}"#
    for (body, status) in [
      (#"{"items":[\#(today)],"nextCursor":"older"}"#, 200), ("not json", 200), ("{}", 500),
    ] {
      history(body, status: status)
      guard case .ready(let snapshot, true) = try await loader.load(now: now, calendar: utc)
      else { return XCTFail() }
      XCTAssertNil(snapshot.finishedToday)
    }
    history("{}", status: 401)
    await expect(.signedOut) { _ = try await self.loader.load(now: self.now, calendar: self.utc) }
  }

  func testPageSixAndMissingRowsCannotClaimClear() async throws {
    loader.send = { [unowned self] request, _ in
      requests.append(request)
      return response(request, 200, #"{"items":[],"total":501,"nextCursor":"more"}"#)
    }
    await expect(.incomplete) { _ = try await self.loader.load() }
    XCTAssertEqual(requests.count, 5)
    loader.send = { [unowned self] request, _ in response(request, 200, #"{"items":[],"total":1}"#)
    }
    await expect(.incomplete) { _ = try await self.loader.load() }
    XCTAssertNil(cache.read(identity: "A"))
  }

  func testMalformedDeadlineCannotSilentlyDropWork() async throws {
    loader.send = { [unowned self] request, _ in
      response(
        request, 200,
        #"{"items":[{"kind":"task","record":{"id":"a","title":"assigned","dueAt":"bad","revision":3}}],"total":1}"#
      )
    }
    await expect(.incomplete) { _ = try await self.loader.load() }
    XCTAssertNil(cache.read(identity: "A"))
  }

  func testLockDuringRefreshNeverDeliversTitles() async throws {
    var reads = 0
    loader.access = { [unowned self] _ in
      reads += 1
      return reads == 1 ? .signedIn(credentials) : .locked
    }
    guard case .count(0) = try await loader.load() else { return XCTFail() }
  }

  func testUnchangedRefreshKeepsBothSizesInteractive() async throws {
    guard case .ready(let first, true) = try await loader.load(now: now),
      case .ready(let second, true) = try await loader.load(now: now)
    else { return XCTFail() }
    XCTAssertEqual(first.generation, second.generation)
  }

  func testMidnightUsesLocalDayLength() {
    var calendar = Calendar(identifier: .gregorian)
    calendar.timeZone = TimeZone(identifier: "America/New_York")!
    for raw in ["2026-03-08T23:45:00-04:00", "2026-11-01T23:45:00-05:00"] {
      let date = parseDate(raw)!
      XCTAssertEqual(
        TodayChecklistSnapshot.nextMidnight(after: date, calendar: calendar)?.timeIntervalSince(
          date), 900)
    }
  }
}
