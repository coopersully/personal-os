import Foundation

// Answering the new-sender question from a widget (`PUT /v1/mail/senders/screen`). Foundation
// only, so the Mac widget bundle and the iPhone widget build the same file.

enum MailSenderDecision: String, Codable, Equatable {
  /// Let them into the inbox.
  case allowed
  /// Keep their mail out of the inbox; nothing is deleted.
  case blocked
}

/// The request body. A nil decision clears the answer, which is how Undo reverses it.
func mailScreenBody(address: String, decision: MailSenderDecision?) throws -> Data {
  struct Body: Encodable {
    var address: String
    var decision: MailSenderDecision?
    func encode(to encoder: Encoder) throws {
      var c = encoder.container(keyedBy: CodingKeys.self)
      try c.encode(address, forKey: .address)
      // The API needs an explicit null to clear an answer.
      try c.encode(decision, forKey: .decision)
    }
    enum CodingKeys: String, CodingKey { case address, decision }
  }
  let encoder = JSONEncoder()
  encoder.outputFormatting = .sortedKeys
  return try encoder.encode(Body(address: address, decision: decision))
}

/// The answer a widget just gave, kept briefly so it can offer Undo.
struct MailScreenAnswer: Codable, Equatable {
  var identity: String
  var address: String
  var name: String?
  var decision: MailSenderDecision
  var answeredAt: Date

  /// How long the widget offers Undo after an answer.
  static let undoWindow: TimeInterval = 10 * 60

  var person: String {
    let trimmed = name?.trimmingCharacters(in: .whitespacesAndNewlines) ?? ""
    return trimmed.isEmpty ? address : trimmed
  }
  /// "Let Jacob in" or "Screened out Jacob".
  var summary: String {
    decision == .allowed ? "Let \(person) in" : "Screened out \(person)"
  }
}

/// The last answer, in the App Group, for the signed-in identity only.
struct MailScreenAnswerStore {
  let container: URL
  var url: URL { container.appendingPathComponent("personal-os-mail-screen-answer-v1.json") }

  func read(identity: String, now: Date = Date()) -> MailScreenAnswer? {
    guard let data = try? Data(contentsOf: url), data.count <= 16 * 1024,
      let answer = try? decoder.decode(MailScreenAnswer.self, from: data),
      answer.identity == identity,
      now.timeIntervalSince(answer.answeredAt) < MailScreenAnswer.undoWindow,
      answer.answeredAt <= now.addingTimeInterval(60)
    else { return nil }
    return answer
  }
  func write(_ answer: MailScreenAnswer) throws {
    try encoder.encode(answer).write(
      to: url, options: [.atomic, .completeFileProtectionUntilFirstUserAuthentication])
  }
  func clear() { try? FileManager.default.removeItem(at: url) }
  /// Removes the stored answer only if it is still `answer`, so undoing one sender never loses
  /// the record of a newer answer.
  func clear(ifStill answer: MailScreenAnswer) {
    guard let data = try? Data(contentsOf: url), data.count <= 16 * 1024,
      let stored = try? decoder.decode(MailScreenAnswer.self, from: data),
      stored.identity == answer.identity, stored.address == answer.address,
      stored.decision == answer.decision,
      abs(stored.answeredAt.timeIntervalSince(answer.answeredAt)) < 1
    else { return }
    clear()
  }
  /// Records the answer the server just applied. If it cannot be saved, any older answer is
  /// removed too, so Undo is never offered for a different sender than the one just answered.
  /// Returns false when Undo is unavailable for this answer.
  @discardableResult func record(_ answer: MailScreenAnswer) -> Bool {
    do {
      try write(answer)
      return true
    } catch {
      clear()
      return false
    }
  }

  private var encoder: JSONEncoder {
    let e = JSONEncoder()
    e.dateEncodingStrategy = .iso8601
    return e
  }
  private var decoder: JSONDecoder {
    let d = JSONDecoder()
    d.dateDecodingStrategy = .iso8601
    return d
  }
}

enum MailScreeningText {
  /// "New sender" or "New sender · 3 waiting", as the inbox card says it.
  static func heading(_ glance: MailGlance) -> String {
    glance.counts.newSenders > 1 ? "New sender · \(glance.counts.newSenders) waiting" : "New sender"
  }
}

enum MailScreenFailure: LocalizedError, Equatable {
  case signedOut
  /// The widget showed another account than the one signed in now.
  case switched
  var errorDescription: String? {
    switch self {
    case .signedOut: return "Open nohmi and sign in"
    case .switched: return "Signed in to another account. The widget is updating."
    }
  }
}

/// Sends a new-sender answer for one person. A widget passes the identity it rendered, and the
/// answer goes only to that person's session; a Shortcuts run passes none and answers for whoever
/// is signed in. `credentials` must return the session of exactly the identity it is given.
struct MailScreenRequest<Credentials> {
  var identity: () -> String?
  var credentials: (_ identity: String) throws -> Credentials
  /// Confirms with the server, before anything is written, that the session belongs to the
  /// captured identity, where the session alone cannot prove it (the Mac's Keychain token is per
  /// server). False, or a failed check, sends nothing.
  var confirm: (_ credentials: Credentials) async throws -> Bool = { _ in true }
  var send: (_ credentials: Credentials, _ body: Data) async throws -> Void

  /// Returns the identity the answer was applied for, or nil when someone else signed in while
  /// the request ran: the answer then belongs to no one the widget now shows, so it is not kept.
  func run(address: String, decision: MailSenderDecision?, rendered: String?) async throws
    -> String?
  {
    guard let captured = identity() else { throw MailScreenFailure.signedOut }
    if let rendered, rendered != captured { throw MailScreenFailure.switched }
    let session = try credentials(captured)
    guard try await confirm(session) else { throw MailScreenFailure.switched }
    try await send(session, mailScreenBody(address: address, decision: decision))
    return identity() == captured ? captured : nil
  }
}

/// The account id in a `GET /v1/me` response (`{ "user": { "id": … } }`), the same id the desktop
/// app writes into the widget snapshot.
func mailSignedInAccountId(_ response: Any?) -> String? {
  guard let user = (response as? [String: Any])?["user"] as? [String: Any],
    let id = user["id"] as? String, !id.isEmpty
  else { return nil }
  return id
}

