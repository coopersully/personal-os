import XCTest

@testable import PersonalOsNative

final class FinanceQuestionTests: XCTestCase {
  private let id = "11111111-1111-4111-8111-111111111111"
  private let category = "22222222-2222-4222-8222-222222222222"
  private var question: FinanceQuestion {
    FinanceQuestion(
      id: id, revision: "3", transactionRevision: "7", merchant: "Corner Market",
      amountCents: 4_210, currencyCode: "USD", direction: "expense", date: "2026-12-05",
      category: "Groceries",
      proposal: .init(type: "classify_transaction", categoryId: category, meaning: "Weekly shop"))
  }
  private struct Lost: Error {}

  /// Runs `work` against a server that answers each request from `reply`, noting every request.
  private func client(
    _ reply: @escaping (String, String) throws -> String,
    seen: @escaping (String, [String: Any]?) -> Void = { _, _ in }
  ) -> FinanceQuestionClient {
    FinanceQuestionClient(identity: "me") { method, path, body in
      seen("\(method) \(path)", body)
      return Data(try reply(method, path).utf8)
    }
  }
  private func resolved(_ resolution: String, revision: String = "4", undo: String = "") -> String {
    #"{"status":"resolved","revision":"\#(revision)","resolution":\#(resolution),"resolutionProvenance":{"actorId":"a"\#(undo)}}"#
  }
  private var accepted: String {
    #"{"type":"classify_transaction","categoryId":"\#(category)","meaning":"Weekly shop","answer":"Use Groceries"}"#
  }
  private let undo = #","undo":{"until":"2026-12-07T16:10:00.000Z","other":1}"#

  private func failure(_ work: () async throws -> Void) async -> FinanceQuestionFailure? {
    do {
      try await work()
      return nil
    } catch { return error as? FinanceQuestionFailure }
  }

  func testReadsTheQuestionAndSaysWhatIsLeft() async throws {
    let body =
      #"{"openQuestions":3,"question":{"id":"\#(id)","revision":"3","transactionRevision":"7","merchant":"Corner Market","amountCents":4210,"currencyCode":"USD","direction":"expense","date":"2026-12-05","category":"Groceries","proposal":{"type":"classify_transaction","categoryId":"\#(category)","meaning":"Weekly shop"}}}"#
    let read = try await client { _, _ in body }.read()
    XCTAssertEqual(read.question, question)
    XCTAssertEqual(read.heading, "Needs you · 3 open")
    XCTAssertEqual(question.detail(locale: Locale(identifier: "en_US")), "$42.10 · Dec 5")
    XCTAssertEqual(FinanceQuestion(token: question.token), question)
    XCTAssertNil(FinanceQuestion(token: "{}"))

    let none = try await client { _, _ in #"{"question":null,"openQuestions":0}"# }.read()
    XCTAssertEqual(none.emptyTitle, "Nothing needs you")
    XCTAssertEqual(
      FinanceNeedsYou(question: nil, openQuestions: 2).emptyDetail,
      "Finances has 2 open questions.")
  }

  func testYesSendsTheExactProposalAndOffersUndo() async throws {
    var requests: [(String, [String: Any]?)] = []
    let saved = resolved(accepted, undo: undo)
    let answer = try await client({ _, _ in saved }, seen: { requests.append(($0, $1)) })
      .answer(question, accept: true)
    XCTAssertEqual(
      requests.map(\.0),
      ["POST /v1/finances/inbox/\(id)/answer", "GET /v1/finances/inbox/history/\(id)"])
    let body = try XCTUnwrap(requests[0].1)
    XCTAssertEqual(body["expectedRevision"] as? String, "3")
    XCTAssertEqual(body["expectedTransactionRevision"] as? String, "7")
    XCTAssertEqual(body["idempotencyKey"] as? String, "decision:\(id):3:7:accept")
    XCTAssertEqual(
      body["resolution"] as? [String: String],
      ["type": "classify_transaction", "categoryId": category, "meaning": "Weekly shop"])
    XCTAssertEqual(answer?.summary, "Corner Market is Groceries")
    XCTAssertEqual(answer?.revision, "4")
    XCTAssertEqual(answer?.until, parseDate("2026-12-07T16:10:00.000Z"))
  }

  func testNoLeavesTheChargeAloneAndCanHaveNoUndo() async throws {
    var body: [String: Any]?
    let saved = resolved(
      #"{"type":"dismiss","rationale":"Declined the proposed category.","answer":"Decline category"}"#
    )
    let answer = try await client({ _, _ in saved }, seen: { body = $1 ?? body })
      .answer(question, accept: false)
    XCTAssertNil(answer)
    XCTAssertEqual((body?["resolution"] as? [String: String])?["type"], "dismiss")
  }

  func testALostResponseIsSettledByHistory() async throws {
    let saved = resolved(accepted, undo: undo)
    let landed = try await client { method, _ in
      if method == "POST" { throw Lost() }
      return saved
    }.answer(question, accept: true)
    XCTAssertNotNil(landed)

    func outcome(_ history: String?) async -> FinanceQuestionFailure? {
      await failure {
        _ = try await self.client { method, _ in
          guard method == "GET", let history else { throw Lost() }
          return history
        }.answer(self.question, accept: true)
      }
    }
    let open = await outcome(#"{"status":"open","revision":"3","context":{"revision":"7"}}"#)
    let moved = await outcome(#"{"status":"open","revision":"5"}"#)
    let charge = await outcome(#"{"status":"open","revision":"3","context":{"revision":"8"}}"#)
    let other = await outcome(
      resolved(#"{"type":"dismiss","rationale":"x","answer":"Decline category"}"#))
    let silent = await outcome(nil)
    XCTAssertEqual(open, .unconfirmed)
    XCTAssertEqual(moved, .changed)
    XCTAssertEqual(charge, .changed)
    XCTAssertEqual(other, .changed)
    XCTAssertEqual(silent, .unconfirmed)
  }

  func testUndoReversesOnlyTheNamedAnswer() async throws {
    var body: [String: Any]?
    try await client({ _, _ in #"{"status":"open","revision":"5"}"# }, seen: { body = $1 ?? body })
      .undo(reviewId: id, revision: "4")
    XCTAssertEqual(body?["expectedRevision"] as? String, "4")
    let refusal = try XCTUnwrap(RefusedRequest(status: 409, message: "no"))
    // Only a refusal ends the offer; a request that never landed can be tried again.
    let cases: [(String, Error, FinanceQuestionFailure)] = [
      ("4", refusal, .undoRefused), ("4", Lost(), .unconfirmed), ("6", refusal, .changed),
    ]
    for (revision, error, expected) in cases {
      let saved = resolved(accepted, revision: revision)
      let result = await failure {
        try await self.client { method, _ in
          if method == "POST" { throw error }
          return saved
        }.undo(reviewId: self.id, revision: "4")
      }
      XCTAssertEqual(result, expected)
    }
    for status in [200, 401, 408, 429, 500, 503] {
      XCTAssertNil(RefusedRequest(status: status, message: "no"))
    }
  }

  func testAnAnswerUndoneOrReplacedElsewhereNoLongerStands() async {
    let answer = FinanceAnswer(
      identity: "me", reviewId: id, revision: "4", summary: "s", until: Date())
    let same = resolved(accepted)
    let replaced = resolved(accepted, revision: "6")
    let kept = await client { _, _ in same }.stands(answer)
    let gone = await client { _, _ in replaced }.stands(answer)
    let reopened = await client { _, _ in #"{"status":"open","revision":"5"}"# }.stands(answer)
    let unread = await client { _, _ in throw Lost() }.stands(answer)
    XCTAssertTrue(kept)
    XCTAssertFalse(gone)
    XCTAssertFalse(reopened)
    XCTAssertTrue(unread)
  }

  func testASessionSwitchStopsTheAnswer() async {
    let result = await failure {
      _ = try await self.client { _, _ in throw FinanceQuestionFailure.switched }
        .answer(self.question, accept: true)
    }
    XCTAssertEqual(result, .switched)
  }

  func testUndoIsKeptForOnePersonUntilItCloses() throws {
    let folder = FileManager.default.temporaryDirectory.appendingPathComponent(UUID().uuidString)
    try FileManager.default.createDirectory(at: folder, withIntermediateDirectories: true)
    defer { try? FileManager.default.removeItem(at: folder) }
    let store = FinanceAnswerStore(container: folder)
    let now = Date(timeIntervalSince1970: 1_000)
    let answer = FinanceAnswer(
      identity: "me", reviewId: id, revision: "4", summary: "s", until: now.addingTimeInterval(60))
    store.record(answer)
    XCTAssertEqual(store.read(identity: "me", now: now), answer)
    XCTAssertNil(store.read(identity: "someone else", now: now))
    XCTAssertNil(store.read(identity: "someone else", now: now.addingTimeInterval(60)))
    XCTAssertTrue(FileManager.default.fileExists(atPath: store.url.path))
    XCTAssertNil(store.read(identity: "me", now: now.addingTimeInterval(60)))
    XCTAssertFalse(FileManager.default.fileExists(atPath: store.url.path))
    store.record(answer)
    store.clear(reviewId: id, revision: "3")
    XCTAssertNotNil(store.read(identity: "me", now: now))
    store.clear(reviewId: id, revision: "4")
    XCTAssertNil(store.read(identity: "me", now: now))
    store.record(answer)
    store.record(nil)
    XCTAssertNil(store.read(identity: "me", now: now))
  }
}
