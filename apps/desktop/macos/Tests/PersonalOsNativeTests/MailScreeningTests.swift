import XCTest

@testable import PersonalOsNative

final class MailScreeningTests: XCTestCase {
  func testBodySendsAnExplicitNullToClearAnAnswer() throws {
    XCTAssertEqual(
      String(decoding: try mailScreenBody(address: "jo@x.test", decision: .allowed), as: UTF8.self),
      #"{"address":"jo@x.test","decision":"allowed"}"#)
    XCTAssertEqual(
      String(decoding: try mailScreenBody(address: "jo@x.test", decision: nil), as: UTF8.self),
      #"{"address":"jo@x.test","decision":null}"#)
  }

  func testAnswerSummaryNamesThePerson() {
    var answer = MailScreenAnswer(
      identity: "me", address: "jacob@landlord.example", name: " Jacob ", decision: .allowed,
      answeredAt: Date())
    XCTAssertEqual(answer.summary, "Let Jacob in")
    answer.name = nil
    answer.decision = .blocked
    XCTAssertEqual(answer.summary, "Screened out jacob@landlord.example")
  }

  func testUndoIsOfferedOnlyToTheSameIdentityWithinItsWindow() throws {
    let directory = FileManager.default.temporaryDirectory.appendingPathComponent(UUID().uuidString)
    try FileManager.default.createDirectory(at: directory, withIntermediateDirectories: true)
    defer { try? FileManager.default.removeItem(at: directory) }
    let store = MailScreenAnswerStore(container: directory)
    let at = Date(timeIntervalSince1970: 1_800_000_000)
    let answer = MailScreenAnswer(
      identity: "https://n.test|me", address: "jo@x.test", name: "Jo", decision: .blocked,
      answeredAt: at)
    try store.write(answer)
    XCTAssertEqual(store.read(identity: "https://n.test|me", now: at.addingTimeInterval(60)), answer)
    XCTAssertNil(store.read(identity: "https://n.test|other", now: at))
    XCTAssertNil(store.read(identity: "https://n.test|me", now: at.addingTimeInterval(11 * 60)))
    store.clear()
    XCTAssertNil(store.read(identity: "https://n.test|me", now: at))
  }

  func testHeadingSaysHowManyAreWaitingOnlyWhenMoreThanOne() {
    func glance(_ newSenders: Int) -> MailGlance {
      MailGlance(
        version: 1, accounts: [], needsReply: [], waitingOn: [], nextNewSender: nil,
        counts: MailGlanceCounts(needReply: 0, waiting: 0, newSenders: newSenders, handledToday: 0),
        checkedAt: nil, generatedAt: "2026-12-07T00:00:00Z")
    }
    XCTAssertEqual(MailScreeningText.heading(glance(1)), "New sender")
    XCTAssertEqual(MailScreeningText.heading(glance(3)), "New sender · 3 waiting")
  }

  /// A widget that showed A's sender is tapped after B signed in: nothing is sent for B.
  func testWidgetAnswerRenderedForAIsRefusedAfterSwitchingToB() async throws {
    var sent: [String] = []
    let request = MailScreenRequest<String>(
      identity: { "B" },
      credentials: { "token-\($0)" },
      send: { token, _ in sent.append(token) })
    do {
      _ = try await request.run(address: "jo@x.test", decision: .allowed, rendered: "A")
      XCTFail("Expected the switched account to be refused")
    } catch MailScreenFailure.switched {}
    XCTAssertEqual(sent, [])
    // A Shortcuts run names no widget account and answers for whoever is signed in.
    let applied = try await request.run(address: "jo@x.test", decision: .allowed, rendered: nil)
    XCTAssertEqual(applied, "B")
    XCTAssertEqual(sent, ["token-B"])
  }

  /// A's answer is sent with A's session; B signs in while it waits, so it is not kept as B's.
  func testAnswerIsNotRecordedForAnotherAccountThatSignedInWhileItWasSent() async throws {
    var current = "A"
    var sent: [String] = []
    let request = MailScreenRequest<String>(
      identity: { current },
      credentials: { "token-\($0)" },
      send: { token, _ in
        sent.append(token)
        current = "B"
      })
    let applied = try await request.run(address: "jo@x.test", decision: .blocked, rendered: "A")
    XCTAssertNil(applied)
    XCTAssertEqual(sent, ["token-A"])
  }

  func testUndoClearsOnlyTheAnswerItUndoes() throws {
    let store = try temporaryStore()
    let x = MailScreenAnswer(
      identity: "A", address: "x@x.test", name: nil, decision: .allowed, answeredAt: Date())
    var y = x
    y.address = "y@x.test"
    y.answeredAt = x.answeredAt.addingTimeInterval(30)
    try store.write(y)
    store.clear(ifStill: x)
    XCTAssertEqual(store.read(identity: "A", now: y.answeredAt)?.address, "y@x.test")
    store.clear(ifStill: y)
    XCTAssertNil(store.read(identity: "A", now: y.answeredAt))
  }

  func testAFailedSaveNeverLeavesUndoForAnEarlierSender() throws {
    let store = try temporaryStore()
    let earlier = MailScreenAnswer(
      identity: "A", address: "x@x.test", name: nil, decision: .allowed, answeredAt: Date())
    try store.write(earlier)
    // The file is replaced by a folder, so writing the new answer fails.
    try FileManager.default.removeItem(at: store.url)
    try FileManager.default.createDirectory(at: store.url, withIntermediateDirectories: false)
    try "x".write(
      to: store.url.appendingPathComponent("keep"), atomically: true, encoding: .utf8)
    var newer = earlier
    newer.address = "y@x.test"
    XCTAssertFalse(store.record(newer))
    XCTAssertNil(store.read(identity: "A"))
  }

  private func temporaryStore() throws -> MailScreenAnswerStore {
    let directory = FileManager.default.temporaryDirectory
      .appendingPathComponent(UUID().uuidString)
    try FileManager.default.createDirectory(at: directory, withIntermediateDirectories: true)
    addTeardownBlock { try? FileManager.default.removeItem(at: directory) }
    return MailScreenAnswerStore(container: directory)
  }
}

