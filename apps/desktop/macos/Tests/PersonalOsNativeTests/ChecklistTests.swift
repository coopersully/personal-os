import XCTest

@testable import PersonalOsNative

extension NativeTests {
  func testChecklistUsesInstantsAndPlanningMidnight() {
    var s = snapshot()
    let date = parseDate("2026-12-12T16:00:00Z")!
    s.tasks = [
      item("14Z", "2026-12-12T09:00:00-05:00"), item("same", "2026-12-12T04:59:00Z"),
      item("future", "2026-12-13T05:00:00Z"), item("reserved", nil),
    ]
    s.tasks[3].scheduledAt = "2026-12-11T17:00:00Z"
    s.reminders = [item("12Z", "2026-12-12T12:00:00Z"), item("same", "2026-12-12T05:00:00Z")]
    let rows = s.todayChecklist(tasks: true, reminders: true, now: date)
    XCTAssertEqual(
      rows.map(\.id), ["reminder:same", "reminder:12Z", "task:14Z", "task:reserved", "task:same"])
    XCTAssertEqual(rows.filter(\.late).map(\.id), ["task:14Z", "task:same"])
    XCTAssertTrue(s.todayChecklist(tasks: false, reminders: false, now: date).isEmpty)
  }

  func testChecklistRefreshOnShortDayAndAtDeadline() {
    var s = snapshot()
    let date = parseDate("2026-03-08T06:00:00Z")!
    s.generatedAt = "2026-03-08T05:58:00Z"
    s.tasks = [
      item("due", "2026-03-08T06:00:00Z"), item("done", "2026-03-08T07:00:00Z", completed: true),
    ]
    let midnight = parseDate("2026-03-09T04:00:00Z")!
    let stale = date.addingTimeInterval(780)
    let tick = date.addingTimeInterval(1)
    XCTAssertEqual(s.checklistRefreshDates(now: date, includeTasks: true), [tick, stale, midnight])
    XCTAssertEqual(s.checklistRefreshDates(now: date, includeTasks: false), [stale, midnight])
    XCTAssertFalse(s.todayChecklist(tasks: true, reminders: false, now: date)[0].late)
    XCTAssertTrue(s.todayChecklist(tasks: true, reminders: false, now: tick)[0].late)
    XCTAssertTrue(s.checklistIsStale(at: stale))
  }

  func testChecklistBusyCalendarKeepsDeadlineAndMidnight() {
    var s = snapshot()
    s.events = (1...30).map { index in
      CalendarItem(
        id: String(index), title: "event",
        startsAt: String(format: "2026-09-08T16:%02d:00Z", index),
        endsAt: "2026-09-08T18:00:00Z", allDay: false, calendarId: "c", status: "confirmed")
    }
    s.tasks = [item("due", "2026-09-08T19:00:00Z")]
    let dates = s.checklistRefreshDates(now: now, includeTasks: true)
    XCTAssertTrue(dates.contains(parseDate("2026-09-08T16:24:00Z")!))
    XCTAssertTrue(dates.contains(parseDate("2026-09-08T19:00:01Z")!))
    XCTAssertEqual(dates.last, parseDate("2026-09-09T04:00:00Z"))
  }

  func testChecklistReservationSurvivesSnapshotLimitWithoutDuplicatingDeadline() {
    var s = snapshot()
    var task = item("reserved", "2026-09-07T12:00:00Z")
    task.scheduledAt = "2026-09-08T18:00:00Z"
    s.tasks = (0..<110).map { item("old-\($0)", "2026-09-01T12:00:00Z") } + [task]
    let filtered = s.filtered(workspaces: ["tasks"], now: now)
    let rows = filtered.todayChecklist(tasks: true, reminders: false, now: now)
    XCTAssertEqual(rows.first?.id, "task:reserved")
    XCTAssertEqual(rows.filter { $0.id == "task:reserved" }.count, 1)
    XCTAssertEqual(rows.first?.late, true)
  }

  private func fixture(_ kind: String = "task") -> (NativeSnapshot, ChecklistCompletion) {
    var s = snapshot()
    let id = UUID().uuidString
    var task = item(id, s.generatedAt)
    task.revision = 3
    task.lifecycle = "open"
    s.tasks = [task]
    var reminder = item(id, s.generatedAt)
    reminder.updatedAt = s.generatedAt
    s.reminders = [reminder]
    return (
      s,
      ChecklistCompletion(
        origin: s.serverUrl, account: s.accountId, kind: kind, id: id,
        version: kind == "task" ? "3" : s.generatedAt)
    )
  }

  func testChecklistCompletesOnlyConfirmedKindWithVersion() async throws {
    for kind in ["task", "reminder"] {
      let (s, action) = fixture(kind)
      let (_, store) = try temporaryStore()
      try store.write(s)
      let path = "/v1/\(kind)s/\(action.id)"
      var requests: [String] = []
      try await action.run(
        snapshot: store.read, credential: { "session" },
        request: { route, token, body in
          requests.append(route)
          XCTAssertEqual(token, "session")
          if route == "/v1/me" { return ["user": ["id": s.accountId]] }
          if route == path {
            XCTAssertNil(body)
            return [
              kind: kind == "task"
                ? ["id": action.id, "title": "a", "revision": 3, "lifecycle": "open"]
                  as [String: Any] : ["id": action.id, "title": "a", "updatedAt": s.generatedAt]
            ]
          }
          let json = try JSONSerialization.jsonObject(with: XCTUnwrap(body)) as? NSDictionary
          if kind == "task" {
            XCTAssertEqual(json, ["expectedRevision": 3])
          } else {
            XCTAssertEqual(json, ["completed": true, "expectedUpdatedAt": s.generatedAt])
          }
          return [kind: ["id": action.id, "completedAt": s.generatedAt, "lifecycle": "completed"]]
        }, remove: { try store.removeCompleted(action) }, now: { self.now })
      XCTAssertEqual(requests, ["/v1/me", path, path + "/complete"])
      let latest = try XCTUnwrap(store.read())
      XCTAssertEqual(latest.tasks.count, kind == "task" ? 0 : 1)
      XCTAssertEqual(latest.reminders.count, kind == "reminder" ? 0 : 1)
    }
  }

  func testChecklistRejectsStaleOrFailedIntentsWithoutRemoval() async {
    enum Failure: CaseIterable {
      case old, stale, filtered, replaced, wrongAccount, changed, cancelled, rotated, switched,
        rejected, unconfirmed, wrongID
    }
    for failure in Failure.allCases {
      var (s, action) = fixture()
      var token = "session"
      var writes = 0
      switch failure {
      case .old: s.generatedAt = "2026-09-08T15:45:00Z"
      case .stale: s.stale = true
      case .filtered: s.tasks = []
      case .replaced: s.tasks[0].revision = 4
      default: break
      }
      do {
        try await action.run(
          snapshot: { s }, credential: { token },
          request: { route, _, body in
            if route == "/v1/me" {
              return ["user": ["id": failure == .wrongAccount ? "other" : s.accountId]]
            }
            if body == nil {
              if failure == .rotated { token = "new" }
              if failure == .switched { s.accountId = "other" }
              return [
                "task": [
                  "id": action.id, "title": "a", "revision": failure == .changed ? 4 : 3,
                  "lifecycle": failure == .cancelled ? "cancelled" : "open",
                ] as [String: Any]
              ]
            }
            writes += 1
            if failure == .rejected { throw URLError(.timedOut) }
            return [
              "task": [
                "id": failure == .wrongID ? "other" : action.id, "lifecycle": "completed",
                "completedAt": failure == .unconfirmed ? "" : s.generatedAt,
              ]
            ]
          }, remove: { XCTFail("Removed after \(failure)") }, now: { self.now })
        XCTFail("Accepted \(failure)")
      } catch {
        XCTAssertEqual(
          writes, [.rejected, .unconfirmed, .wrongID].contains(failure) ? 1 : 0, "\(failure)")
      }
    }
  }

  func testChecklistHostReplayCannotRestoreAConfirmedVersion() throws {
    for kind in ["task", "reminder"] {
      let (original, action) = fixture(kind)
      let (_, store) = try temporaryStore()
      try store.write(original)
      try store.removeCompleted(action)

      // The host still has the pre-tap brief on a failed poll or settings refresh.
      var replay = original
      replay.stale = true
      try store.write(replay)
      let stale = try XCTUnwrap(store.read())
      XCTAssertTrue(stale.stale)
      XCTAssertFalse(action.matches(stale))
      XCTAssertEqual(stale.tasks.count + stale.reminders.count, 1)

      replay.stale = false
      replay.generatedAt = "2026-09-08T16:00:30Z"
      try store.write(replay)
      XCTAssertFalse(action.matches(try XCTUnwrap(store.read())))

      // A real reopen has a new concurrency token even with the same record ID.
      replay.tasks[0].revision = 5
      replay.reminders[0].updatedAt = replay.generatedAt
      try store.write(replay)
      let reopened = try XCTUnwrap(store.read())
      XCTAssertNil(reopened.completedChecklistVersions)
      XCTAssertEqual(reopened.tasks.first?.revision, 5)
      XCTAssertEqual(reopened.reminders.first?.updatedAt, replay.generatedAt)
    }
  }

  func testChecklistCompletionMarkersRetireWithWorkspaceVisibility() throws {
    let (original, action) = fixture()
    let (_, store) = try temporaryStore()
    try store.write(original)
    try store.removeCompleted(action)
    XCTAssertEqual(store.read()?.completedChecklistVersions?.count, 1)
    try store.write(original.filtered(workspaces: ["reminders"], now: now))
    let filtered = try XCTUnwrap(store.read())
    XCTAssertNil(filtered.completedChecklistVersions)
    XCTAssertTrue(filtered.tasks.isEmpty)
    XCTAssertEqual(filtered.reminders.count, 1)
  }

  func testChecklistCompletionCannotHideAnotherAccountsRow() throws {
    let (original, action) = fixture()
    let (_, store) = try temporaryStore()
    try store.write(original)
    try store.removeCompleted(action)
    var replacement = original
    replacement.accountId = "replacement"
    try store.write(replacement)
    XCTAssertEqual(store.read()?.tasks.first?.id, action.id)
  }

  func testChecklistLateResponseCannotEraseReplacementOrReopenedTask() throws {
    let (s, action) = fixture()
    let (_, store) = try temporaryStore()
    var latest = s
    latest.accountId = "replacement"
    try store.write(latest)
    try store.removeCompleted(action)
    XCTAssertEqual(store.read()?.tasks.count, 1)
    latest = s
    latest.tasks[0].revision = 5
    try store.write(latest)
    try store.removeCompleted(action)
    XCTAssertEqual(store.read()?.tasks.first?.revision, 5)
  }
}
