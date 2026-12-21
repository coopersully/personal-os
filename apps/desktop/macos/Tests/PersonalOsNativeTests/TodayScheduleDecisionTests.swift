import XCTest

@testable import PersonalOsNative

final class TodayScheduleDecisionTests: XCTestCase {
  let id = "3415c4ff-34c0-46b5-b7b6-f9d83d4aa234"

  private func glance(workspace: String = "calendar", revision: String? = nil) throws -> TodayGlance
  {
    let field = revision.map { #","decisionRevision":\#($0)"# } ?? ""
    let body = """
      {"version":1,"verdict":{"kind":"needs_you","count":1},
       "needsYou":[{"id":"decision:\(workspace):\(id)","workspace":"\(workspace)",
         "kind":"decision","recordId":"\(id)","title":"Meet Jo","urgency":"decision",
         "path":"/reviews","action":"yes_no"\(field)}],
       "checklist":[],"handledCount":0,
       "sources":[{"workspace":"\(workspace)","coverage":"covered"}],
       "agentConnected":true,"timeZone":"UTC","generatedAt":"2026-12-18T15:00:00Z"}
      """
    let parsed = try XCTUnwrap(TodayGlance.decode(Data(body.utf8)))
    return try XCTUnwrap(TodayGlance.decode(JSONEncoder().encode(parsed)))
  }

  func testOldIntentCannotAnswerReopenedChoice() throws {
    let first = try glance()
    let button = try XCTUnwrap(first.scheduleDecision(for: first.needsYou[0]))
    XCTAssertEqual(button.expectedRevision, "1")
    XCTAssertEqual(
      button, TodayScheduleDecision(workspace: "calendar", recordId: id, expectedRevision: nil))
    let latest = try glance(revision: #""9007199254740993""#)
    let reopened = try XCTUnwrap(latest.scheduleDecision(for: latest.needsYou[0]))
    XCTAssertEqual(reopened.expectedRevision, "9007199254740993")
    XCTAssertEqual(reopened.answerBody(accept: false)["expectedRevision"], "9007199254740993")
    XCTAssertFalse(button.isPending(in: latest))
    XCTAssertTrue(reopened.isPending(in: latest))
  }

  func testRefreshDuringAnswerKeepsReopenedRevisionAndRequestsFreshTimeline() async throws {
    let directory = FileManager.default.temporaryDirectory.appendingPathComponent(UUID().uuidString)
    try FileManager.default.createDirectory(at: directory, withIntermediateDirectories: true)
    defer { try? FileManager.default.removeItem(at: directory) }
    let cache = TodayGlanceCache(container: directory)
    let first = try glance()
    try cache.write(first, identity: "session")
    let button = try XCTUnwrap(first.scheduleDecision(for: first.needsYou[0]))
    let reopened = try glance(revision: #""3""#)
    var reloads = 0
    let confirmed = try await button.answer(
      accept: true,
      write: { body in
        XCTAssertEqual(body["expectedRevision"], "1")
        // The loader refreshed after the intent read v1, before its receipt returned.
        try cache.write(reopened, identity: "session")
        return try JSONEncoder().encode([
          "id": self.id, "workspace": "calendar", "status": "accepted", "decisionRevision": "2",
        ])
      },
      reload: { reloads += 1 })
    XCTAssertTrue(confirmed)
    XCTAssertEqual(reloads, 1)
    XCTAssertEqual(cache.read(identity: "session")?.needsYou, reopened.needsYou)
  }

  func testLegacyTaskIntentAcceptsOnlyTheSameUUIDInTheLowercaseReceipt() throws {
    let button = try XCTUnwrap(
      TodayScheduleDecision(workspace: "tasks", recordId: id.uppercased(), expectedRevision: nil))
    func receipt(_ target: String) throws -> Data {
      try JSONEncoder().encode([
        "id": target, "workspace": "tasks", "status": "accepted", "decisionRevision": "2",
      ])
    }
    XCTAssertTrue(try button.confirmed(by: receipt(id), accept: true))
    XCTAssertFalse(
      try button.confirmed(by: receipt("3415c4ff-34c0-46b5-b7b6-f9d83d4aa235"), accept: true))
    XCTAssertFalse(try button.isPending(in: glance(workspace: "tasks")))
  }

  func testAnswerRequiresExactOwnerReceiptAfterConcurrentUndo() throws {
    let first = try glance()
    let button = try XCTUnwrap(first.scheduleDecision(for: first.needsYou[0]))
    func receipt(
      _ status: String, _ revision: String, workspace: String = "calendar", target: String? = nil
    ) throws -> Data {
      try JSONEncoder().encode([
        "id": target ?? id, "workspace": workspace, "status": status, "decisionRevision": revision,
      ])
    }
    XCTAssertEqual(button.answerBody(accept: true), ["choice": "accept", "expectedRevision": "1"])
    XCTAssertEqual(
      button.answerBody(accept: false), ["choice": "decline", "expectedRevision": "1"])
    XCTAssertTrue(try button.confirmed(by: receipt("accepted", "2"), accept: true))
    XCTAssertTrue(try button.confirmed(by: receipt("declined", "2"), accept: false))
    let now = try glance(revision: #""9007199254740993""#)
    let reopened = try XCTUnwrap(now.scheduleDecision(for: now.needsYou[0]))
    XCTAssertTrue(try reopened.confirmed(by: receipt("accepted", "9007199254740994"), accept: true))
    for unexpected in try [
      Data(), Data("{}".utf8), receipt("pending", "3"), receipt("accepted", "4"),
      receipt("declined", "2"), receipt("accepted", "02"),
      receipt("accepted", "2", workspace: "tasks"),
      receipt("accepted", "2", target: "other"),
    ] {
      XCTAssertFalse(button.confirmed(by: unexpected, accept: true))
    }
  }

  func testMalformedRevisionsAreNeverLegacyEvenAfterCaching() throws {
    for raw in [
      "null", "1", "false", #""""#, #""0""#, #""01""#, #""1\n""#, #""1.5""#,
      #""12345678901234567890""#,
    ] {
      let g = try glance(revision: raw)
      XCTAssertNil(g.scheduleDecision(for: g.needsYou[0]), raw)
    }
    for badID in ["../events", "other", id + "\n"] {
      XCTAssertNil(
        TodayScheduleDecision(workspace: "tasks", recordId: badID, expectedRevision: "1"))
    }
  }

  func testOnlyAnUnambiguousAccessibleScheduleProposalCanBeAnswered() throws {
    for workspace in ["mail", "finances"] {
      let g = try glance(workspace: workspace)
      XCTAssertNil(g.scheduleDecision(for: g.needsYou[0]))
    }
    let first = try glance(workspace: "tasks")
    let choice = try XCTUnwrap(first.scheduleDecision(for: first.needsYou[0]))
    let changes: [(inout TodayGlance) -> Void] = [
      { $0.needsYou[0].kind = "task" }, { $0.needsYou[0].action = "open" },
      { $0.needsYou[0].path = "/mail" }, { $0.needsYou[0].id = "decision:calendar:self" },
      { $0.needsYou.append(first.needsYou[0]) }, { $0.needsYou.removeAll() },
      { $0.sources[0].coverage = "no_access" }, { $0.sources.removeAll() },
      { $0.verdict.kind = .stale }, { $0.agentConnected = false },
    ]
    for change in changes {
      var current = first
      change(&current)
      XCTAssertFalse(choice.isPending(in: current))
    }
  }
}
