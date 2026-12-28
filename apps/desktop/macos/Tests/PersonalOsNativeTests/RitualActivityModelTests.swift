import XCTest

@testable import PersonalOsNative

final class RitualActivityModelTests: XCTestCase {
  typealias State = RitualActivityAttributes.ContentState
  private let bed = RitualActivityStep(id: "bed", name: "Make the bed", kind: .check)
  private let stretch = RitualActivityStep(id: "stretch", name: "Stretch", kind: .check)
  private let page = RitualActivityStep(id: "page", name: "Read one page", kind: .check)
  private let one = RitualActivityStep(id: "one", name: "Pick the one thing", kind: .answer)

  func testNamesComeBackOnlyForTheSameProgress() {
    let step = RitualActivityStep(id: "bed", name: "Make the bed", kind: .check)
    let named = RitualActivityAttributes.ContentState(total: 3, done: 1, next: [step])
    let hidden = named.hidingNames
    XCTAssertEqual(hidden.next, [])
    XCTAssertEqual(hidden.done, 1)
    XCTAssertEqual(hidden.naming([step], done: 1), named)
    // The activity moved on since the app read those names.
    XCTAssertEqual(hidden.naming([step], done: 0), hidden)
  }

  func testAttributesAndStateEncodeStablyForActivityKit() throws {
    let attributes = RitualActivityAttributes(ritualId: "r1", title: "Morning", phase: "morning")
    let state = State(
      total: 5, done: 1, next: [bed, one], after: "3 things need you",
      endsAt: Date(timeIntervalSince1970: 1_800_000_000))
    let encoder = JSONEncoder()
    encoder.outputFormatting = .sortedKeys
    // Every copy of the type (app, its module and the widget) decodes these exact keys.
    XCTAssertEqual(
      String(decoding: try encoder.encode(attributes), as: UTF8.self),
      #"{"phase":"morning","ritualId":"r1","title":"Morning"}"#)
    XCTAssertEqual(try JSONDecoder().decode(State.self, from: encoder.encode(state)), state)
    XCTAssertEqual(
      String(decoding: try encoder.encode(bed), as: UTF8.self),
      #"{"id":"bed","kind":"check","name":"Make the bed"}"#)
  }

  func testLinesSayWhatIsLeftWithoutPressure() {
    var state = State(total: 5, done: 1, next: [bed, stretch, page, one])
    XCTAssertEqual(RitualActivityText.label(title: " Morning ", state: state), "Morning · 1 of 5")
    XCTAssertEqual(RitualActivityText.headline(title: "Morning", state: state), "Make the bed")
    XCTAssertEqual(
      RitualActivityText.details(state, stale: false).first, "Stretch, Read one page, Pick the one thing")
    XCTAssertEqual(RitualActivityText.details(state, stale: true).first, "Whenever you’re ready.")
    state.total = 9
    XCTAssertEqual(
      RitualActivityText.details(state, stale: false).first, "Stretch, Read one page and 5 more")
    XCTAssertEqual(
      RitualActivityText.details(state, stale: false),
      ["Stretch, Read one page and 5 more", "Stretch and 6 more", "7 more after this"])
    let last = State(total: 5, done: 4, next: [one])
    XCTAssertEqual(RitualActivityText.details(last, stale: false).first, "Last one")
    let hidden = State(total: 5, done: 1)
    XCTAssertEqual(RitualActivityText.headline(title: "Morning", state: hidden), "4 steps left")
    XCTAssertEqual(RitualActivityText.details(hidden, stale: false).first, "Open nohmi to see them")
    XCTAssertEqual(
      RitualActivityText.headline(title: "Morning", state: State(total: 5, done: 4)), "1 step left")
    let done = State(total: 5, done: 5, after: "3 things need you")
    XCTAssertEqual(RitualActivityText.label(title: "Morning", state: done), "Morning")
    XCTAssertEqual(RitualActivityText.headline(title: "Morning", state: done), "Morning done")
    XCTAssertEqual(RitualActivityText.details(done, stale: false).first, "3 things need you")
    XCTAssertEqual(ritualActivityURL.absoluteString, "personal-os://today?ritual=due")
  }

  func testOnlyATickFinishesFromTheLockScreen() {
    func action(_ kind: RitualActivityStep.Kind, stale: Bool = false) -> String? {
      RitualActivityText.action(
        State(total: 2, done: 0, next: [.init(id: "a", name: "A", kind: kind)]), stale: stale)
    }
    XCTAssertNil(action(.check))
    XCTAssertEqual(action(.check, stale: true), "Open")
    XCTAssertEqual(action(.answer), "Answer")
    XCTAssertEqual(action(.decide), "Review")
    XCTAssertEqual(action(.show), "Read")
    XCTAssertEqual(RitualActivityText.action(State(total: 2, done: 0), stale: false), "Open")
  }

  func testTickingMovesOnOnceAndAFailedSaveBringsTheStepBack() throws {
    let state = State(total: 3, done: 0, next: [bed, stretch, one])
    let ticked = try XCTUnwrap(state.ticking("bed"))
    XCTAssertEqual(ticked, State(total: 3, done: 1, next: [stretch, one]))
    XCTAssertNil(ticked.ticking("bed"), "a second tap changes nothing")
    let twice = try XCTUnwrap(ticked.ticking("stretch"))
    XCTAssertNil(twice.ticking("one"), "an answer needs the app")
    let restored = twice.restoring(bed)
    XCTAssertEqual(restored, State(total: 3, done: 1, next: [bed, one], unsaved: true))
    XCTAssertEqual(restored.restoring(bed), restored)
    // Names hidden while the tick was saving stay hidden when it fails.
    let hidden = twice.hidingNames.restoring(bed, named: false)
    XCTAssertEqual(hidden.done, twice.done - 1)
    XCTAssertEqual(hidden.next, [])
    XCTAssertEqual(
      RitualActivityText.details(hidden, stale: false).first,
      "Didn’t save. Open nohmi to try again.")
    XCTAssertEqual(twice.restoring(bed, named: false), hidden)
    XCTAssertEqual(
      RitualActivityText.details(restored, stale: false).first, "Didn’t save. Tap the check to try again.")
    XCTAssertEqual(restored.ticking("bed")?.unsaved, false)
    XCTAssertEqual(twice.completed, State(total: 3, done: 3))
    XCTAssertTrue(twice.completed.finished)
  }

  func testTheArcMatchesTheRitualCard() {
    let arc = RitualActivityArc(size: CGSize(width: 343, height: 40))
    XCTAssertEqual(arc.start, CGPoint(x: 8, y: 30))
    XCTAssertEqual(arc.control, CGPoint(x: 171.5, y: -12))
    XCTAssertEqual(arc.points(1), [CGPoint(x: 171.5, y: 9)])
    let points = arc.points(5)
    XCTAssertEqual(points.count, 5)
    XCTAssertEqual(points[2].x, 171.5, accuracy: 0.01)
    XCTAssertEqual(points[0].y, points[4].y, accuracy: 0.01)
    XCTAssertEqual(arc.points(0), [])
  }

  /// A tiny ritual server: the replies in order, and what was sent.
  private final class Server {
    var replies: [Result<String, Error>]
    var sent: [(method: String, path: String, body: [String: Any]?)] = []
    init(_ replies: [Result<String, Error>]) { self.replies = replies }
    func send(_ method: String, _ path: String, _ body: [String: Any]?) throws -> Data {
      sent.append((method, path, body))
      return Data(try replies.removeFirst().get().utf8)
    }
  }
  private struct Conflict: Error {}
  private func ritual(_ status: String = "pending", revision: Int = 2, responses: String = "")
    -> Result<String, Error>
  {
    .success(
      #"{"current":{"id":"r1","status":"\#(status)","revision":\#(revision),"responses":[\#(responses)]}}"#)
  }
  private func tick(_ server: Server, step: String = "bed") async throws -> Bool {
    try await RitualActivitySave.tick(
      ritualId: "r1", stepId: step, now: Date(timeIntervalSince1970: 0)
    ) { try server.send($0, $1, $2) }
  }

  func testATickSavesAtTheLatestRevision() async throws {
    let text = #"{"stepId":"sleep","submitted":true,"value":"Well"}"#
    let server = Server([ritual(revision: 7, responses: text), ritual(revision: 8)])
    let completed = try await tick(server, step: "make bed é")
    XCTAssertFalse(completed)
    XCTAssertEqual(server.sent[0].path, "/v1/rituals/current")
    XCTAssertEqual(server.sent[1].method, "PUT")
    XCTAssertEqual(
      server.sent[1].path, "/v1/rituals/occurrences/r1/responses/make%20bed%20%C3%A9")
    let body = try XCTUnwrap(server.sent[1].body)
    XCTAssertEqual(body["expectedRevision"] as? Int, 7)
    XCTAssertEqual(body["value"] as? Bool, true)
    XCTAssertEqual(body["submitted"] as? Bool, true)
    XCTAssertEqual(body["tracksReading"] as? Bool, true)
    XCTAssertEqual(body["observedAt"] as? String, "1970-01-01T00:00:00Z")
    XCTAssertNotNil(UUID(uuidString: body["requestId"] as? String ?? ""))
  }

  func testTheLastTickCompletesTheRitual() async throws {
    let last = try await tick(Server([ritual(), ritual("completed")]))
    XCTAssertTrue(last)
    let next = try await tick(Server([ritual(), .success(#"{"current":null}"#)]))
    XCTAssertTrue(next)
    let already = try await tick(Server([ritual("completed")]))
    XCTAssertTrue(already)
  }

  func testAConflictOrALostReplyIsReadBackOnce() async throws {
    let moved = Server([ritual(), .failure(Conflict()), ritual(revision: 3), ritual(revision: 4)])
    let saved = try await tick(moved)
    XCTAssertFalse(saved)
    XCTAssertEqual(moved.sent[3].body?["expectedRevision"] as? Int, 3)
    let ticked = #"{"stepId":"bed","submitted":true,"value":true}"#
    let lost = Server([ritual(), .failure(Conflict()), ritual(revision: 3, responses: ticked)])
    let found = try await tick(lost)
    XCTAssertFalse(found)
    XCTAssertEqual(lost.sent.count, 3)
  }

  func testATickFailsWhenTheRitualIsOverOrTheSaveKeepsFailing() async {
    let failing: [[Result<String, Error>]] = [
      [ritual("skipped")], [.success(#"{"current":null}"#)], [.success("no")],
      [ritual(), .failure(Conflict()), ritual(), .failure(Conflict())],
    ]
    for replies in failing {
      do {
        _ = try await tick(Server(replies))
        XCTFail("This tick should not have saved.")
      } catch {}
    }
  }
}
