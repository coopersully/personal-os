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
}
