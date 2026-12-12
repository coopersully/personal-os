import CryptoKit
import Foundation

// The Mail glance (`GET /v1/mail/glance`, version 1) as widgets and App Intents read it. Foundation
// only, so the same file can build into the Mac widget bundle and an iPhone widget target.

struct MailGlancePerson: Codable, Equatable {
  var name: String?
  var address: String
  /// The name a person would say: the display name, else the address.
  var display: String {
    let trimmed = name?.trimmingCharacters(in: .whitespacesAndNewlines) ?? ""
    return trimmed.isEmpty ? address : trimmed
  }
}
struct MailGlanceNeedsReply: Codable, Equatable, Identifiable {
  var threadId: String
  var accountId: String
  var from: MailGlancePerson
  /// Where a reply goes when the latest message named a Reply-To; nil otherwise.
  var replyTo: MailGlancePerson? = nil
  var subject: String
  var waitingSince: String
  var reason: String?
  var draftReady: Bool
  var id: String { threadId }
}
struct MailGlanceWaitingOn: Codable, Equatable, Identifiable {
  var threadId: String
  var accountId: String
  var person: MailGlancePerson
  var subject: String
  var since: String
  var id: String { threadId }
}
struct MailGlanceNewSender: Codable, Equatable {
  var threadId: String
  var name: String?
  var address: String
  var subject: String
  var receivedAt: String
}
struct MailGlanceAccount: Codable, Equatable, Identifiable {
  var id: String
  var label: String
  var email: String?
}
struct MailGlanceCounts: Codable, Equatable {
  var needReply: Int
  var waiting: Int
  var newSenders: Int
  var handledToday: Int
}
struct MailGlance: Codable, Equatable {
  static let supportedVersion = 1
  var version: Int
  var accounts: [MailGlanceAccount]
  var needsReply: [MailGlanceNeedsReply]
  var waitingOn: [MailGlanceWaitingOn]
  var nextNewSender: MailGlanceNewSender?
  var counts: MailGlanceCounts
  var checkedAt: String?
  var generatedAt: String

  /// Decodes the API's `{ "glance": … }` body or a bare glance, refusing other versions.
  static func decode(_ data: Data) throws -> MailGlance {
    struct Envelope: Decodable { var glance: MailGlance }
    let decoder = JSONDecoder()
    let glance: MailGlance
    if let wrapped = try? decoder.decode(Envelope.self, from: data) {
      glance = wrapped.glance
    } else {
      glance = try decoder.decode(MailGlance.self, from: data)
    }
    guard glance.version == supportedVersion else {
      throw NativeError.message("Update nohmi to read this Mail summary")
    }
    return glance
  }
}

/// The in-app route for one conversation, opened through `nohmi://open?path=…`.
func mailThreadPath(_ threadId: String) -> String {
  var c = URLComponents()
  c.path = "/mail"
  c.queryItems = [URLQueryItem(name: "thread", value: threadId)]
  return c.string ?? "/mail"
}

/// "Get mail that needs me" for a shortcut. It answers only from a fresh glance, so an automation
/// never concludes nothing needs a reply from an old copy, and it reports the full count beside
/// the few conversations the glance lists.
enum MailNeedsMeList {
  struct Answer: Equatable {
    /// Longest waiting first; the glance lists only the first few.
    var listed: [MailGlanceNeedsReply]
    /// Every conversation that needs a reply, listed or not.
    var total: Int
    /// When the glance was made; it identifies this answer.
    var generatedAt: String
    /// Some conversations that need a reply aren't listed.
    var hasMore: Bool { total > listed.count }
  }

  enum Refusal: Error, Equatable {
    /// Only an earlier copy could be read.
    case stale
    /// Mail hasn't finished its first check, so there is nothing to vouch for.
    case notChecked

    var message: String {
      switch self {
      case .stale:
        return "Couldn't get Mail's latest state, so I didn't return an older list. Try again when you're online."
      case .notChecked:
        return "Mail hasn't finished checking your inbox yet, so I can't say what needs you."
      }
    }
  }

  static func answer(_ glance: MailGlance, stale: Bool) throws -> Answer {
    if stale { throw Refusal.stale }
    guard glance.checkedAt != nil else { throw Refusal.notChecked }
    return Answer(
      listed: glance.needsReply, total: max(glance.counts.needReply, glance.needsReply.count),
      generatedAt: glance.generatedAt)
  }

  static func dialog(_ answer: Answer) -> String {
    let total = answer.total
    if total == 0 { return "Nothing needs your reply." }
    let noun = total == 1 ? "conversation needs" : "conversations need"
    if answer.listed.count >= total { return "\(total) \(noun) your reply." }
    return "\(total) \(noun) your reply. Here are the \(answer.listed.count) waiting longest."
  }
}

enum MailGlanceText {
  /// How long, compact for a widget row: "now", "12m", "3h", "2d", "3w".
  static func waited(_ since: String, now: Date) -> String {
    guard let start = parseDate(since) else { return "" }
    let minutes = max(0, Int(now.timeIntervalSince(start) / 60))
    if minutes < 1 { return "now" }
    if minutes < 60 { return "\(minutes)m" }
    let hours = minutes / 60
    if hours < 24 { return "\(hours)h" }
    let days = hours / 24
    return days < 14 ? "\(days)d" : "\(days / 7)w"
  }
  /// How long, spoken: "a few minutes", "3 hours", "1 day", "2 weeks".
  static func spokenDuration(_ since: String, now: Date) -> String {
    guard let start = parseDate(since) else { return "a while" }
    let hours = max(0, Int(now.timeIntervalSince(start) / 3600))
    func unit(_ n: Int, _ word: String) -> String { n == 1 ? "1 \(word)" : "\(n) \(word)s" }
    if hours < 1 { return "a few minutes" }
    if hours < 24 { return unit(hours, "hour") }
    let days = hours / 24
    return days < 14 ? unit(days, "day") : unit(days / 7, "week")
  }
  /// "Checked 9:40", in the device's time format, or nil before the first sync.
  static func checked(_ checkedAt: String?, timeZone: TimeZone = .current) -> String? {
    checkedTime(checkedAt, timeZone: timeZone).map { "Checked \($0)" }
  }
  static func checkedTime(_ checkedAt: String?, timeZone: TimeZone = .current) -> String? {
    guard let at = parseDate(checkedAt) else { return nil }
    let f = DateFormatter()
    f.timeZone = timeZone
    f.dateStyle = .none
    f.timeStyle = .short
    return f.string(from: at)
  }
  /// A Lock Screen line when nothing needs the person. An empty glance from the last check only
  /// vouches for that time, so a stale one never says "Nothing needs you" unqualified.
  static func lockScreenEmpty(_ glance: MailGlance, stale: Bool, timeZone: TimeZone = .current)
    -> String
  {
    guard glance.checkedAt != nil else { return "Mail is checking" }
    guard stale else { return "Nothing needs you" }
    return checkedTime(glance.checkedAt, timeZone: timeZone).map { "Nothing as of \($0)" }
      ?? "May be outdated"
  }
  /// "2 waiting · 45 handled today · Checked 9:40", leaving out zero parts. Never a count of
  /// what needs the person: the names say that.
  static func footer(_ glance: MailGlance, timeZone: TimeZone = .current) -> String {
    [
      glance.counts.waiting > 0 ? "\(glance.counts.waiting) waiting" : nil,
      glance.counts.handledToday > 0 ? "\(glance.counts.handledToday) handled today" : nil,
      checked(glance.checkedAt, timeZone: timeZone),
    ].compactMap { $0 }.joined(separator: " · ")
  }
  /// Siri's answer to "What needs me?": names and subjects, longest waiting first.
  static func needsYouSpoken(_ glance: MailGlance, now: Date, timeZone: TimeZone = .current)
    -> String
  {
    let checkedLine = checkedTime(glance.checkedAt, timeZone: timeZone).map {
      " Mail last checked at \($0)."
    }
    // Never say all clear without proof: before the first sync there is nothing to vouch for.
    guard glance.checkedAt != nil else {
      return "Mail hasn't finished checking your inbox yet, so I can't say what needs you."
    }
    guard !glance.needsReply.isEmpty else { return "Nothing needs you." + (checkedLine ?? "") }
    let spoken = glance.needsReply.prefix(3).map { row in
      let draft = row.draftReady ? ", and a draft is ready" : ""
      return
        "\(row.from.display) about \(row.subject), waiting \(spokenDuration(row.waitingSince, now: now))\(draft)"
    }
    let more = glance.counts.needReply - spoken.count
    let tail = more > 0 ? " And \(more) more." : ""
    return spoken.joined(separator: ". ") + "." + tail
  }
  /// Siri's answer to "Who am I waiting on?".
  static func waitingOnSpoken(_ glance: MailGlance, now: Date) -> String {
    guard glance.checkedAt != nil else {
      return "Mail hasn't finished checking your inbox yet, so I can't say who you're waiting on."
    }
    guard !glance.waitingOn.isEmpty else { return "You're not waiting on anyone." }
    let spoken = glance.waitingOn.prefix(3).map {
      "\($0.person.display) about \($0.subject), \(spokenDuration($0.since, now: now))"
    }
    let more = glance.counts.waiting - spoken.count
    return "You're waiting on " + spoken.joined(separator: "; ") + "."
      + (more > 0 ? " And \(more) more." : "")
  }
}

/// The last glance a widget or intent read, kept in the App Group so a failed refresh shows the
/// previous answer marked as possibly outdated rather than an empty widget. Scoped to one
/// signed-in identity and one account filter; a sign-out or account change never shows it.
struct MailGlanceCache {
  let container: URL
  var url: URL { container.appendingPathComponent("personal-os-mail-glance-v1.json") }
  private struct Entry: Codable {
    var identity: String
    var filter: String
    var glance: MailGlance
  }
  private func read() -> [Entry] {
    guard let data = try? Data(contentsOf: url), data.count <= 512 * 1024,
      let entries = try? JSONDecoder().decode([Entry].self, from: data)
    else { return [] }
    return entries
  }
  static func filterKey(_ accountIds: [String]) -> String { accountIds.sorted().joined(separator: ",") }
  func read(identity: String, accountIds: [String]) -> MailGlance? {
    let key = Self.filterKey(accountIds)
    return read().first { $0.identity == identity && $0.filter == key }?.glance
  }
  func write(_ glance: MailGlance, identity: String, accountIds: [String]) throws {
    let key = Self.filterKey(accountIds)
    // Keep a handful of filters for the current identity only.
    var entries = read().filter { $0.identity == identity && $0.filter != key }
    entries.insert(Entry(identity: identity, filter: key, glance: glance), at: 0)
    let data = try JSONEncoder().encode(Array(entries.prefix(8)))
    try data.write(to: url, options: [.atomic, .completeFileProtectionUntilFirstUserAuthentication])
  }
  func clear() { try? FileManager.default.removeItem(at: url) }
}

/// Who a widget reads Mail for: the App Group marker `origin|sha256(token)` (lowercase hex) that
/// the iPhone app writes next to the shared Keychain session.
enum MailWidgetIdentity {
  static func marker(origin: String, token: String) -> String { "\(origin)|\(digest(token))" }
  static func digest(_ token: String) -> String {
    SHA256.hash(data: Data(token.utf8)).map { String(format: "%02x", $0) }.joined()
  }
  /// True when the Keychain session belongs to the marked person. The app writes the two one after
  /// the other, so a mismatch means a sign-in or switch is midway: nothing may be read or cached
  /// under the marker until they agree. Origins compare after `normalize`.
  static func matches(
    _ marker: String?, origin: String, token: String,
    normalize: (String) -> String? = { $0 }
  ) -> Bool {
    guard let marker, let bar = marker.lastIndex(of: "|"),
      let markedOrigin = normalize(String(marker[..<bar])), markedOrigin == normalize(origin)
    else { return false }
    return marker[marker.index(after: bar)...] == digest(token)
  }
  /// A cached glance may stand in for a fresh one only while the person it was read for is still
  /// the one signed in.
  static func fallback<T>(_ cached: T?, readFor captured: String, now current: String?) -> T? {
    current == captured ? cached : nil
  }
}

/// Siri's "draft a reply" on one conversation: reuse an unsent nohmi draft, else save an empty
/// one, then open the conversation. Nothing is ever sent. A new draft is saved only after the
/// lookup confirmed there is none, so Siri never doubles a draft it could not see. Only the
/// session refusing (signed out, locked, not set up) ends the request; any other failure opens
/// the conversation alone and says why.
enum MailReplyDraftPlan {
  /// A draft from the drafts list, as Siri needs it.
  struct Draft: Decodable, Equatable {
    var id: String
    var threadId: String?
    var sentAt: String?
    var sendStatus: String
    /// True when a managed Mail decision owns the draft; only that decision can edit it.
    var managedDecision: Bool?

    init(
      id: String, threadId: String?, sentAt: String? = nil, sendStatus: String = "draft",
      managedDecision: Bool? = nil
    ) {
      (self.id, self.threadId, self.sentAt, self.sendStatus, self.managedDecision) =
        (id, threadId, sentAt, sendStatus, managedDecision)
    }
    /// Unsent and still a draft on this conversation.
    func isUnsent(on threadId: String) -> Bool {
      self.threadId == threadId && sentAt == nil && sendStatus == "draft"
    }
    var ownedByDecision: Bool { managedDecision == true }
  }

  enum Outcome: Equatable {
    /// An unsent draft already on the conversation.
    case existing(String)
    /// A new empty draft, saved after the lookup found none.
    case created(String)
    /// The existing drafts could not be checked, so nothing was saved.
    case lookupFailed
    /// No draft was found, and saving a new one failed.
    case saveFailed
    /// The conversation's only unsent reply belongs to a Mail decision, so nothing was saved.
    case decisionOwned

    var draftId: String? {
      switch self {
      case .existing(let id), .created(let id): return id
      case .lookupFailed, .saveFailed, .decisionOwned: return nil
      }
    }
    /// What Siri says when it opens the conversation without a draft.
    var spoken: String? {
      switch self {
      case .existing, .created: return nil
      case .lookupFailed:
        return "I opened the conversation, but couldn't check for an existing draft, so I didn't save a new one."
      case .saveFailed: return "I opened the conversation, but couldn't save a draft."
      case .decisionOwned:
        return "A reply to this is waiting in a Mail decision, so I opened the conversation and didn't save a draft."
      }
    }
  }

  /// Whether a failure is the session's refusal, which the person must resolve in nohmi.
  static func stops(_ error: Error) -> Bool { error is MailGlanceLoadFailure }

  /// `drafts` lists the conversation's drafts. An ordinary unsent one is reused; one a Mail
  /// decision owns is never opened in the ordinary composer and never gets a draft beside it.
  static func draft(
    on threadId: String, drafts: () async throws -> [Draft], create: () async throws -> String
  ) async throws -> Outcome {
    let unsent: [Draft]
    do {
      unsent = try await drafts().filter { $0.isUnsent(on: threadId) }
    } catch let error where stops(error) {
      throw error
    } catch {
      // Too large, offline or malformed: a draft may exist, so none is saved.
      return .lookupFailed
    }
    if let ordinary = unsent.first(where: { !$0.ownedByDecision }) { return .existing(ordinary.id) }
    if !unsent.isEmpty { return .decisionOwned }
    do {
      return .created(try await create())
    } catch let error where stops(error) {
      throw error
    } catch {
      return .saveFailed
    }
  }
}

enum MailGlanceLoadFailure: Error {
  case signedOut
  /// Locked with nothing cached yet.
  case locked
  case unavailable(String)
  /// None of the requested accounts is connected any more.
  case notFound
}

/// What a widget may use for one person's session.
enum MailWidgetAccess<Credentials> {
  case signedIn(Credentials)
  case signedOut
  /// The device is locked, so the Keychain will not release the token.
  case locked
  case unavailable
}

/// Reads one person's glance for a widget or intent. The identity is captured once and is the
/// only one the credentials, the post-fetch check and the cache key are tied to: `access` must
/// return credentials for exactly that identity, so a switch midway, even A to B and back to A,
/// can never publish or cache B's glance as A's.
struct MailGlanceSessionReader<Credentials> {
  var identity: () -> String?
  var access: (_ expected: String) -> MailWidgetAccess<Credentials>
  var cache: MailGlanceCache?
  var fetch: (_ credentials: Credentials, _ accountIds: [String]) async throws -> MailGlance
  /// Errors the caller handles itself, rethrown as they are.
  var passThrough: (Error) -> Bool = { _ in false }

  func load(accountIds: [String]) async throws -> (glance: MailGlance, stale: Bool) {
    guard let identity = identity() else {
      // Signed out: forget what the last person's widgets showed.
      cache?.clear()
      throw MailGlanceLoadFailure.signedOut
    }
    let cached = cache?.read(identity: identity, accountIds: accountIds)
    let credentials: Credentials
    switch access(identity) {
    case .signedIn(let value): credentials = value
    case .signedOut: throw MailGlanceLoadFailure.signedOut
    case .locked:
      if let cached = try stillCurrent(cached, readFor: identity) { return (cached, true) }
      throw MailGlanceLoadFailure.locked
    case .unavailable:
      if let cached = try stillCurrent(cached, readFor: identity) { return (cached, true) }
      throw MailGlanceLoadFailure.unavailable("Open nohmi to finish setting up widgets.")
    }
    do {
      let glance = try await fetch(credentials, accountIds)
      // A sign-out or switch while the request ran must not publish this glance.
      guard self.identity() == identity else { throw MailGlanceLoadFailure.signedOut }
      try? cache?.write(glance, identity: identity, accountIds: accountIds)
      return (glance, false)
    } catch MailGlanceLoadFailure.signedOut {
      throw MailGlanceLoadFailure.signedOut
    } catch where passThrough(error) {
      throw error
    } catch {
      if let cached = try stillCurrent(cached, readFor: identity) { return (cached, true) }
      throw MailGlanceLoadFailure.unavailable(error.localizedDescription)
    }
  }

  /// The cached glance, only while the person it was read for is still signed in. A sign-out or
  /// switch since the capture throws `signedOut`, so the old person's glance is never shown.
  private func stillCurrent(_ cached: MailGlance?, readFor captured: String) throws -> MailGlance? {
    let current = identity()
    if current != captured { throw MailGlanceLoadFailure.signedOut }
    return MailWidgetIdentity.fallback(cached, readFor: captured, now: current)
  }
}

/// The session the iPhone app shares with its widgets, as stored in the Keychain.
struct MailWidgetCredentials: Decodable {
  var origin: String
  var token: String
}

/// What a Keychain lookup for the widget session returned.
enum MailWidgetKeychainRead {
  case found(Data)
  case notFound
  /// The device is locked, so the Keychain will not release the token.
  case locked
  case failed
}

extension MailWidgetIdentity {
  /// The Keychain session, only if it belongs to `expected`: a session another person wrote
  /// midway through a switch reads as unavailable. Origins are canonicalized by `normalize`.
  static func access(
    _ read: MailWidgetKeychainRead, expecting expected: String?,
    normalize: (String) -> String?
  ) -> MailWidgetAccess<MailWidgetCredentials> {
    switch read {
    case .found(let data):
      guard let credentials = try? JSONDecoder().decode(MailWidgetCredentials.self, from: data),
        let origin = normalize(credentials.origin), !credentials.token.isEmpty
      else { return .signedOut }
      guard matches(expected, origin: origin, token: credentials.token, normalize: normalize)
      else { return .unavailable }
      return .signedIn(MailWidgetCredentials(origin: origin, token: credentials.token))
    case .notFound: return .signedOut
    case .locked: return .locked
    case .failed: return .unavailable
    }
  }
}

extension MailGlanceSessionReader where Credentials == MailWidgetCredentials {
  /// The iPhone widgets' reader: the Keychain session is accepted only for the identity the load
  /// captured. `identity` reads the App Group marker and `keychain` the shared Keychain item.
  static func widgets(
    identity: @escaping () -> String?,
    keychain: @escaping () -> MailWidgetKeychainRead,
    normalize: @escaping (String) -> String?,
    cache: MailGlanceCache?,
    fetch: @escaping (MailWidgetCredentials, [String]) async throws -> MailGlance,
    passThrough: @escaping (Error) -> Bool = { _ in false }
  ) -> Self {
    MailGlanceSessionReader(
      identity: identity,
      access: { MailWidgetIdentity.access(keychain(), expecting: $0, normalize: normalize) },
      cache: cache, fetch: fetch, passThrough: passThrough)
  }
}

