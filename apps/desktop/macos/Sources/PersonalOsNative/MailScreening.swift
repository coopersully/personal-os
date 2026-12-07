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
