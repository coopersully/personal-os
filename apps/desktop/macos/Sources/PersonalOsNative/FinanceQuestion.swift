import Foundation

// Answering one Finances yes-or-no question from a widget. Foundation only, so the Mac widget
// bundle and the iPhone widget build the same file. An answer files a charge under a category or
// leaves it as it is; nothing here can move money. Answers go through the ordinary Finance Inbox
// routes, bound to the exact revisions the widget showed.

/// `question` in `GET /v1/finances/glance/needs-you`.
struct FinanceQuestion: Codable, Equatable {
  struct Proposal: Codable, Equatable {
    var type: String
    var categoryId: String
    var meaning: String?
  }
  var id: String
  var revision: String
  var transactionRevision: String
  var merchant: String
  var amountCents: Int
  var currencyCode: String?
  var direction: String
  var date: String
  var category: String
  var proposal: Proposal

  /// The same words and command key the app sends, so one question answered twice stays one answer.
  func body(accept: Bool) -> [String: Any] {
    var resolution: [String: Any] = [
      "type": "dismiss", "rationale": "Declined the proposed category.",
    ]
    if accept {
      resolution = ["type": proposal.type, "categoryId": proposal.categoryId]
      if let meaning = proposal.meaning { resolution["meaning"] = meaning }
    }
    return [
      "resolution": resolution, "answer": answer(accept: accept), "expectedRevision": revision,
      "expectedTransactionRevision": transactionRevision,
      "idempotencyKey":
        "decision:\(id):\(revision):\(transactionRevision):\(accept ? "accept" : "decline")",
    ]
  }
  func answer(accept: Bool) -> String { accept ? "Use \(category)" : "Decline category" }
  /// What the widget says after the answer.
  func summary(accept: Bool) -> String {
    accept ? "\(merchant) is \(category)" : "Left \(merchant) as it was"
  }

  /// "$42.10 · Dec 5"; money in is marked, since the charge is what most people expect.
  func detail(locale: Locale = .current) -> String {
    let amount = FinanceMoney.format(
      cents: amountCents, currencyCode: currencyCode, locale: locale)
    return [direction == "income" ? "\(amount) in" : amount, day(locale: locale)]
      .compactMap { $0 }.joined(separator: " · ")
  }
  private func day(locale: Locale) -> String? {
    let parts = date.split(separator: "-").compactMap { Int($0) }
    var calendar = Calendar(identifier: .gregorian)
    calendar.timeZone = TimeZone(identifier: "UTC")!
    guard parts.count == 3,
      let day = calendar.date(from: DateComponents(year: parts[0], month: parts[1], day: parts[2]))
    else { return nil }
    let f = DateFormatter()
    f.timeZone = calendar.timeZone
    f.locale = locale
    f.setLocalizedDateFormatFromTemplate("MMMd")
    return f.string(from: day)
  }

  /// A button carries the whole question it was drawn for, so an answer never lands on a newer one.
  var token: String {
    (try? JSONEncoder().encode(self)).map { String(decoding: $0, as: UTF8.self) } ?? ""
  }
  init?(token: String) {
    guard let value = try? JSONDecoder().decode(Self.self, from: Data(token.utf8)) else {
      return nil
    }
    self = value
  }
  init(
    id: String, revision: String, transactionRevision: String, merchant: String, amountCents: Int,
    currencyCode: String?, direction: String, date: String, category: String, proposal: Proposal
  ) {
    self.id = id
    self.revision = revision
    self.transactionRevision = transactionRevision
    self.merchant = merchant
    self.amountCents = amountCents
    self.currencyCode = currencyCode
    self.direction = direction
    self.date = date
    self.category = category
    self.proposal = proposal
  }
}

struct FinanceNeedsYou: Codable, Equatable {
  var question: FinanceQuestion?
  /// Everything in Finances waiting on the person, including what a widget can't ask.
  var openQuestions: Int

  /// "Needs you", or "Needs you · 3 open" when there is more than the one shown.
  var heading: String { openQuestions > 1 ? "Needs you · \(openQuestions) open" : "Needs you" }
  /// The words when there is no question to ask here.
  var emptyTitle: String {
    openQuestions > 0 ? "Open nohmi to answer" : "Nothing needs you"
  }
  var emptyDetail: String {
    guard openQuestions > 0 else { return "Finances has no open questions." }
    return openQuestions == 1
      ? "Finances has 1 open question."
      : "Finances has \(openQuestions) open questions."
  }
}

/// The answer a widget just gave, kept only while the server still lets it be undone.
struct FinanceAnswer: Codable, Equatable {
  var identity: String
  var reviewId: String
  /// The answered case's revision, which names the one answer Undo may reverse.
  var revision: String
  var summary: String
  var until: Date
}

/// The last answer, in the App Group, for the signed-in identity only.
struct FinanceAnswerStore {
  let container: URL
  var url: URL { container.appendingPathComponent("personal-os-finance-answer-v1.json") }

  func read(identity: String, now: Date = Date()) -> FinanceAnswer? {
    guard let saved = stored(), saved.identity == identity else { return nil }
    guard now < saved.until else {
      clear()
      return nil
    }
    return saved
  }
  /// Keeps `answer`, or forgets the older one when this answer can't be kept or undone, so Undo is
  /// never offered for a different question than the one just answered.
  func record(_ answer: FinanceAnswer?) {
    guard let answer, let data = try? JSONEncoder().encode(answer),
      (try? data.write(
        to: url, options: [.atomic, .completeFileProtectionUntilFirstUserAuthentication])) != nil
    else { return clear() }
    try? FileManager.default.setAttributes([.posixPermissions: 0o600], ofItemAtPath: url.path)
  }
  /// Forgets one answer, leaving a newer one its own Undo.
  func clear(reviewId: String, revision: String) {
    guard let saved = stored(), saved.reviewId == reviewId, saved.revision == revision else {
      return
    }
    clear()
  }
  func clear() { try? FileManager.default.removeItem(at: url) }
  private func stored() -> FinanceAnswer? {
    guard let data = try? Data(contentsOf: url), data.count <= 16 * 1024 else { return nil }
    return try? JSONDecoder().decode(FinanceAnswer.self, from: data)
  }
}

enum FinanceQuestionFailure: LocalizedError, Equatable {
  /// The widget was drawn for another session than the one signed in now.
  case switched
  /// The charge or the proposal changed since the widget was drawn.
  case changed
  case unconfirmed
  case undoRefused
  var errorDescription: String? {
    switch self {
    case .switched: return "Your nohmi session changed. The widget is updating."
    case .changed: return "That question changed. The widget is updating."
    case .unconfirmed: return "nohmi couldn\u{2019}t confirm that. Open nohmi to check."
    case .undoRefused: return "That answer can\u{2019}t be undone anymore. Change it in nohmi."
    }
  }
}

/// The server answered and said no, unlike a request that may never have reached it.
struct RefusedRequest: LocalizedError {
  let errorDescription: String?
  let status: Int
  /// Nil when `status` doesn't settle the request: a success, a server error, a timeout, a rate
  /// limit or an expired session.
  init?(status: Int, message: String) {
    guard (400..<500).contains(status), ![401, 408, 429].contains(status) else { return nil }
    errorDescription = message
    self.status = status
  }
}

/// Reads, answers and undoes for one signed-in session. `send` must use exactly that session and
/// throw if it is no longer the current one. The case's own history decides what happened, so a
/// lost response is never reported as an answer, or as a failure when it landed.
struct FinanceQuestionClient {
  let identity: String
  let send: (_ method: String, _ path: String, _ body: [String: Any]?) async throws -> Data

  func read() async throws -> FinanceNeedsYou {
    try JSONDecoder().decode(
      FinanceNeedsYou.self, from: await send("GET", "/v1/finances/glance/needs-you", nil))
  }

  /// Returns the answer to offer Undo for, or nil when the server recorded no exact inverse.
  func answer(_ question: FinanceQuestion, accept: Bool) async throws -> FinanceAnswer? {
    let id = try Self.segment(question.id)
    do {
      _ = try await send("POST", "/v1/finances/inbox/\(id)/answer", question.body(accept: accept))
    } catch {
      // It may already have been applied; the history below says.
    }
    let history = try await history(id)
    guard history.status == "resolved" else {
      if let revision = history.revision, revision != question.revision {
        throw FinanceQuestionFailure.changed
      }
      if let revision = history.context?.revision, revision != question.transactionRevision {
        throw FinanceQuestionFailure.changed
      }
      throw FinanceQuestionFailure.unconfirmed
    }
    guard let saved = history.resolution, saved.answer == question.answer(accept: accept),
      saved.type == (accept ? question.proposal.type : "dismiss"),
      !accept || saved.categoryId == question.proposal.categoryId
    else { throw FinanceQuestionFailure.changed }
    guard let revision = history.revision, let until = history.undoUntil else { return nil }
    return FinanceAnswer(
      identity: identity, reviewId: question.id, revision: revision,
      summary: question.summary(accept: accept), until: until)
  }

  func undo(reviewId: String, revision: String) async throws {
    let id = try Self.segment(reviewId)
    var refused = false
    do {
      _ = try await send(
        "POST", "/v1/finances/inbox/\(id)/undo", ["expectedRevision": revision])
    } catch {
      // As above: the history decides. A refusal only says whether trying again could help.
      refused = error is RefusedRequest
    }
    let history = try await history(id)
    if history.status == "resolved" {
      guard history.revision == revision else { throw FinanceQuestionFailure.changed }
      throw refused ? FinanceQuestionFailure.undoRefused : FinanceQuestionFailure.unconfirmed
    }
  }

  /// False once the case's history shows `answer` was undone or replaced elsewhere. When the
  /// history can't be read the offer stays; the server still decides when Undo is pressed.
  func stands(_ answer: FinanceAnswer) async -> Bool {
    guard let id = try? Self.segment(answer.reviewId), let history = try? await history(id) else {
      return true
    }
    return history.status == "resolved" && history.revision == answer.revision
  }

  private struct History: Decodable {
    struct Context: Decodable { var revision: String? }
    struct Resolution: Decodable {
      var type: String?
      var answer: String?
      var categoryId: String?
    }
    struct Provenance: Decodable {
      struct Undo: Decodable { var until: String? }
      var undo: Undo?
    }
    var status: String
    var revision: String?
    var context: Context?
    var resolution: Resolution?
    var resolutionProvenance: Provenance?
    var undoUntil: Date? { parseDate(resolutionProvenance?.undo?.until) }
  }
  private func history(_ id: String) async throws -> History {
    let data: Data
    do {
      data = try await send("GET", "/v1/finances/inbox/history/\(id)", nil)
    } catch let failure as FinanceQuestionFailure {
      throw failure
    } catch {
      throw FinanceQuestionFailure.unconfirmed
    }
    guard let value = try? JSONDecoder().decode(History.self, from: data) else {
      throw FinanceQuestionFailure.unconfirmed
    }
    return value
  }
  private static func segment(_ id: String) throws -> String {
    guard UUID(uuidString: id) != nil else { throw FinanceQuestionFailure.changed }
    return id
  }
}
