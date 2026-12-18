import XCTest

@testable import PersonalOsNative

final class TodayChecklistTests: XCTestCase {
  let now = parseDate("2026-09-08T15:00:00Z")!
  var utc: Calendar {
    var c = Calendar(identifier: .gregorian)
    c.timeZone = TimeZone(identifier: "UTC")!
    return c
  }
  func task(_ id: String, _ due: String?) -> TodayChecklistItem {
    TodayChecklistItem(id: id, kind: .task, title: id, dueAt: due)
  }
  func reminder(_ id: String, _ due: String?) -> TodayChecklistItem {
    TodayChecklistItem(id: id, kind: .reminder, title: id, dueAt: due)
  }
  func snapshot(_ items: [TodayChecklistItem]) -> TodayChecklistSnapshot {
    TodayChecklistSnapshot(version: 1, generatedAt: "2026-09-08T15:00:00Z", items: items)
  }

  func testMergesKindsTodayFirstAndMarksOnlyMissedTaskDeadlinesLate() {
    let s = snapshot([
      task("task-today", "2026-09-08T18:00:00Z"), task("task-missed", "2026-09-06T17:00:00Z"),
      task("task-undated", nil), task("task-tomorrow", "2026-09-09T09:00:00Z"),
      reminder("reminder-today", "2026-09-08T10:00:00Z"),
      reminder("reminder-rolled", "2026-09-07T09:00:00Z"),
      // Earlier today but already past: still today, never late.
      task("task-this-morning", "2026-09-08T08:00:00Z"),
    ])
    let rows = s.rows(now: now, calendar: utc)
    XCTAssertEqual(
      rows.map(\.id),
      [
        "task:task-this-morning", "reminder:reminder-today", "task:task-today", "task:task-missed",
        "reminder:reminder-rolled",
      ])
    XCTAssertEqual(rows.filter(\.late).map(\.id), ["task:task-missed"])
    XCTAssertEqual(rows.filter(\.dueToday).count, 3)
  }

  func testEmptyAndDuplicateItems() {
    XCTAssertTrue(snapshot([]).rows(now: now, calendar: utc).isEmpty)
    let twice = snapshot([task("a", "2026-09-08T12:00:00Z"), task("a", "2026-09-08T12:00:00Z")])
    XCTAssertEqual(twice.rows(now: now, calendar: utc).count, 1)
    // A task and a reminder may share an ID without colliding.
    let shared = snapshot([
      task("a", "2026-09-08T12:00:00Z"), reminder("a", "2026-09-08T12:00:00Z"),
    ])
    XCTAssertEqual(shared.rows(now: now, calendar: utc).map(\.id), ["reminder:a", "task:a"])
  }

  func testRowsRollOverAtMidnight() {
    let s = snapshot([task("t", "2026-09-08T18:00:00Z")])
    let tomorrow = parseDate("2026-09-09T08:00:00Z")!
    let row = s.rows(now: tomorrow, calendar: utc).first
    XCTAssertEqual(row?.late, true)
    XCTAssertEqual(row?.dueToday, false)
  }

  func testComingUpNamesOnlyTheNearestTaskDeadlineWithinTheLookahead() {
    let s = snapshot([
      task("today", "2026-09-08T20:00:00Z"), reminder("soon-reminder", "2026-09-09T08:00:00Z"),
      task("in-two-days", "2026-09-10T09:00:00Z"), task("tomorrow", "2026-09-09T12:00:00Z"),
      task("too-far", "2026-09-12T09:00:00Z"),
    ])
    XCTAssertEqual(s.comingUp(now: now, calendar: utc)?.id, "tomorrow")
    XCTAssertNil(
      snapshot([task("too-far", "2026-09-12T09:00:00Z")]).comingUp(now: now, calendar: utc))
    XCTAssertNil(
      snapshot([reminder("r", "2026-09-09T08:00:00Z")]).comingUp(now: now, calendar: utc))
  }

  func testRemovingDropsOnlyTheCheckedItem() {
    let s = snapshot([task("a", nil), reminder("a", nil), task("b", nil)])
    XCTAssertEqual(
      s.removing(id: "a", kind: .task).items.map { "\($0.kind):\($0.id)" },
      ["reminder:a", "task:b"])
  }

  func testText() {
    let utcZone = TimeZone(identifier: "UTC")!
    XCTAssertEqual(TodayChecklistText.left(3), "3 left")
    XCTAssertNil(TodayChecklistText.left(0))
    XCTAssertEqual(
      TodayChecklistText.comingUp(
        task("renew passport", "2026-09-10T09:00:00Z"), timeZone: utcZone),
      "next: renew passport · thu")
    XCTAssertNil(TodayChecklistText.time(nil))
    XCTAssertEqual(
      TodayChecklistText.time(
        "2026-09-08T09:30:00Z", timeZone: utcZone, locale: Locale(identifier: "en_US")
      )?.contains("9:30"), true)
  }

  func testRoutes() {
    XCTAssertEqual(
      todayChecklistItemURL(task("t1", nil)).absoluteString,
      "personal-os://task-editor?id=t1&kind=task")
    XCTAssertEqual(
      todayChecklistItemURL(reminder("r1", nil)).absoluteString,
      "personal-os://task-editor?id=r1&kind=reminder")
  }

  func testCacheIsScopedToOneIdentity() throws {
    let dir = FileManager.default.temporaryDirectory.appendingPathComponent(UUID().uuidString)
    try FileManager.default.createDirectory(at: dir, withIntermediateDirectories: true)
    defer { try? FileManager.default.removeItem(at: dir) }
    let cache = TodayChecklistCache(container: dir)
    let s = snapshot([task("a", "2026-09-08T12:00:00Z")])
    try cache.write(s, identity: "one")
    XCTAssertEqual(cache.read(identity: "one"), s)
    XCTAssertNil(cache.read(identity: "two"))
    cache.clear()
    XCTAssertNil(cache.read(identity: "one"))
  }
}
