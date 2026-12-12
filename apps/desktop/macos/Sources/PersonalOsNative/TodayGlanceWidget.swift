import Foundation

// The iPhone's additions to the shared Today glance (TodayGlance.swift, shared with the Mac widget
// and menu bar): reading the API's `{ "glance": … }` envelope, Lock Screen and spoken wording, app
// links and a per-identity cache. Foundation only; symlinked into the iPhone widget target's
// `_shared` folder next to TodayGlance.swift, and tested here by TodayGlanceWidgetTests.

extension TodayGlance {
  /// Decodes `GET /v1/today/glance` (`{ "glance": … }`) or a bare glance. Other versions and
  /// malformed bodies throw, so a widget or Siri says it needs an update instead of guessing.
  static func decodeResponse(_ data: Data) throws -> TodayGlance {
    // Unwrap the envelope and hand the inner object to the shared decoder unchanged.
    let inner =
      ((try? JSONSerialization.jsonObject(with: data)) as? [String: Any])?["glance"]
      .flatMap { $0 as? [String: Any] }
      .flatMap { try? JSONSerialization.data(withJSONObject: $0) } ?? data
    guard let glance = decode(inner) else {
      throw NativeError.message("Update nohmi to read this Today summary")
    }
    return glance
  }

  /// A glance read from the cache because a fresh one could not be read: its verdict becomes
  /// stale as of when it was generated (or older), never clear.
  func asCached(now: Date) -> TodayGlance {
    var copy = self
    copy.verdict = effectiveVerdict(now: now, hostStale: true)
    return copy
  }
}

/// An in-app path from the glance as a `personal-os://` link. Glance paths are web paths such as
/// `/mail?thread=…`; the app's link handler maps record links to their native screens.
func todayLinkURL(_ path: String) -> URL {
  let root = URL(string: "personal-os:///")!
  guard path.hasPrefix("/"), !path.hasPrefix("//"), path != "/" else { return root }
  return URL(string: "personal-os:/" + path) ?? root
}
/// Opens Today on its due ritual. The iPhone ritual card reads `ritual=due`.
let todayCheckInURL = URL(string: "personal-os://today?ritual=due")!
let todayURL = URL(string: "personal-os://today")!

extension TodayGlanceText {
  /// The shared verdict line in the glance's own time zone.
  static func verdictLine(_ glance: TodayGlance) -> String {
    verdictLine(glance.verdict, timeZone: glance.timeZone)
  }

  /// "6:10": hour and minute in the glance's time zone, without AM or PM.
  static func clock(_ raw: String?, timeZone: String) -> String? {
    guard let at = parseDate(raw) else { return nil }
    let f = DateFormatter()
    f.locale = Locale(identifier: "en_US_POSIX")
    f.timeZone = TimeZone(identifier: timeZone) ?? .current
    f.dateFormat = "h:mm"
    return f.string(from: at)
  }

  /// The compact count a Lock Screen shows: "2 need you", "1 needs you", "You're clear",
  /// "Last checked 6:10". Counts only; never a title.
  static func compactVerdict(_ glance: TodayGlance) -> String {
    switch glance.verdict.kind {
    case .needsYou:
      return glance.verdict.count == 1 ? "1 needs you" : "\(glance.verdict.count) need you"
    case .notSetUp: return "Set up nohmi"
    case .clear, .stale, .noAccess, .unknown: return verdictLine(glance)
    }
  }

  /// "leave 2:40" when nohmi knows when to leave, else "next 3:00".
  static func nextTime(_ event: TodayGlanceNextEvent, timeZone: String) -> String? {
    if let leave = clock(event.leaveBy, timeZone: timeZone) { return "leave \(leave)" }
    return clock(event.startsAt, timeZone: timeZone).map { "next \($0)" }
  }

  /// Event and departure times are schedule details, outside the default counts-only view.
  static func lockLine(_ glance: TodayGlance, showTitles: Bool) -> String {
    let verdict = compactVerdict(glance)
    guard showTitles, let event = glance.nextEvent else { return verdict }
    if let leave = clock(event.leaveBy, timeZone: glance.timeZone) {
      return "\(verdict) · \(event.title) leave \(leave)"
    }
    guard let start = clock(event.startsAt, timeZone: glance.timeZone) else { return verdict }
    return "\(verdict) · \(event.title) \(start)"
  }

  /// The rows a widget may show: needs-you first, then open checklist items, as one list.
  static func rows(_ glance: TodayGlance) -> [TodayGlanceItem] {
    let known = Set(glance.needsYou.map(\.recordId))
    let checklist = glance.checklist.filter { !$0.done && !known.contains($0.recordId) }.map {
      TodayGlanceItem(
        id: $0.id, workspace: "tasks", kind: $0.kind, recordId: $0.recordId, title: $0.title,
        context: nil, urgency: "due_today", at: nil, path: $0.path, action: "complete",
        reason: nil)
    }
    return glance.needsYou + checklist
  }

  /// A title as a locked surface may show it: the title itself only with titles turned on.
  static func title(_ item: TodayGlanceItem, showTitles: Bool) -> String {
    showTitles ? item.title : placeholder(item)
  }
  /// What a row is, without saying what it says: "A task", "A decision".
  static func placeholder(_ item: TodayGlanceItem) -> String {
    switch item.kind {
    case "task": return "A task"
    case "reminder": return "A reminder"
    case "mail_thread": return "An email"
    case "event": return "An event"
    case "decision": return "A decision"
    case "finance_review": return "A money review"
    default: return "An item"
    }
  }

  /// Siri's answer to "What needs me today?": the verdict and up to three items. With titles off
  /// (a locked phone without the opt-in) it says the count only.
  static func needsYouSpoken(_ glance: TodayGlance, showTitles: Bool) -> String {
    var sentences = [verdictLine(glance) + "."]
    if glance.verdict.kind == .stale, glance.verdict.count > 0 {
      sentences.append(
        glance.verdict.count == 1
          ? "1 thing needs you so far." : "\(glance.verdict.count) things need you so far.")
    }
    guard showTitles, !glance.needsYou.isEmpty else { return sentences.joined(separator: " ") }
    let spoken = glance.needsYou.prefix(3).map { clipped($0.title, to: 48) }
    sentences.append(listSentence(Array(spoken)))
    let more = glance.verdict.count - spoken.count
    if more > 0 { sentences.append("And \(more) more.") }
    return sentences.joined(separator: " ")
  }

  /// "Play my nohmi briefing": about twenty seconds. Verdict, up to three items, the next event,
  /// the money line and what was handled. Titles, event names and money stay out unless allowed.
  static func briefingSpoken(_ glance: TodayGlance, showTitles: Bool) -> String {
    var sentences = [needsYouSpoken(glance, showTitles: showTitles)]
    if showTitles, let event = glance.nextEvent,
      let start = time(event.startsAt, timeZone: glance.timeZone)
    {
      let leave = time(event.leaveBy, timeZone: glance.timeZone).map { ", leave by \($0)" } ?? ""
      sentences.append("Next, \(clipped(event.title, to: 48)) at \(start)\(leave).")
    }
    if showTitles, let money = glance.money {
      let line = money.text.trimmingCharacters(in: .whitespacesAndNewlines)
      if !line.isEmpty { sentences.append(line.hasSuffix(".") ? line : line + ".") }
    }
    if glance.handledCount > 0 {
      sentences.append(
        glance.handledCount == 1
          ? "nohmi handled 1 thing for you."
          : "nohmi handled \(glance.handledCount) things for you.")
    }
    return sentences.joined(separator: " ")
  }

  private static func listSentence(_ titles: [String]) -> String {
    switch titles.count {
    case 0: return ""
    case 1: return "\(titles[0])."
    case 2: return "\(titles[0]), and \(titles[1])."
    default: return titles.dropLast().joined(separator: ", ") + ", and \(titles.last!)."
    }
  }
}

/// The last Today glance a widget or intent read, kept in the App Group so a locked phone or a
/// failed refresh shows the previous answer marked as possibly outdated. Scoped to one signed-in
/// identity; a sign-out or account switch never shows it.
struct TodayGlanceCache {
  let container: URL
  var url: URL { container.appendingPathComponent("personal-os-today-glance-v1.json") }
  private struct Entry: Codable {
    var identity: String
    var glance: TodayGlance
  }
  func read(identity: String) -> TodayGlance? {
    guard let data = try? Data(contentsOf: url), data.count <= 512 * 1024,
      let entry = try? JSONDecoder().decode(Entry.self, from: data), entry.identity == identity,
      entry.glance.version == TodayGlance.supportedVersion
    else { return nil }
    return entry.glance
  }
  func write(_ glance: TodayGlance, identity: String) throws {
    let data = try JSONEncoder().encode(Entry(identity: identity, glance: glance))
    try data.write(
      to: url, options: [.atomic, .completeFileProtectionUntilFirstUserAuthentication])
  }
  /// Drops one row after the person acted on it from a widget, so the next render never shows
  /// it again while the server catches up.
  func remove(recordId: String, identity: String) {
    guard var glance = read(identity: identity) else { return }
    let before = glance.needsYou.count
    glance.needsYou.removeAll { $0.recordId == recordId }
    if glance.needsYou.count < before, glance.verdict.kind == .needsYou {
      glance.verdict.count = max(0, glance.verdict.count - 1)
      // Only a fresh read may say clear: an emptied cache shows when it was last checked.
      if glance.verdict.count == 0 { glance.verdict.kind = .stale }
    }
    glance.checklist = glance.checklist.map {
      var item = $0
      if item.recordId == recordId { item.done = true }
      return item
    }
    try? write(glance, identity: identity)
  }
  func clear() { try? FileManager.default.removeItem(at: url) }
}

/// The marker verifies Keychain ownership. The generation also changes on A → B → A.
struct TodaySession: Equatable {
  let identity: String
  let generation: String
  var cacheKey: String { identity + "|" + generation }

  func requireCurrent(_ current: TodaySession?, rendered: String? = nil) throws {
    guard current == self, rendered == nil || rendered == generation else {
      throw TodayReadFailure.signedOut
    }
  }
}

enum TodayReadFailure: Error {
  case signedOut
  case locked
  case unavailable
}

extension TodayGlance {
  var expiresAt: Date? {
    parseDate(generatedAt)?.addingTimeInterval(Self.freshFor)
  }

  func isCurrent(at now: Date) -> Bool {
    guard let expiresAt else { return false }
    return now < expiresAt && expiresAt.timeIntervalSince(now) <= Self.freshFor + 60
  }
}

/// Keep the same generation through the credential lookup, network request and cache fallback.
/// Unavailable credentials cannot prove either identity or unlock, so never use them as fallback.
struct TodaySessionReader {
  struct Result {
    let session: TodaySession
    let glance: TodayGlance
    let stale: Bool
    let locked: Bool

    enum Speech { case needsYou, briefing }

    /// Title consent never includes financial details, even on the short Siri path.
    func speech(_ kind: Speech, titlesWhenLocked: Bool) -> String {
      let visible = locked ? glance.hidingFinances() : glance
      let titles = !locked || titlesWhenLocked
      let answer: String
      switch kind {
      case .needsYou: answer = TodayGlanceText.needsYouSpoken(visible, showTitles: titles)
      case .briefing: answer = TodayGlanceText.briefingSpoken(visible, showTitles: titles)
      }
      return stale && !locked ? "From the last check: " + answer : answer
    }
  }

  let current: () -> TodaySession?
  let access: (String) -> MailWidgetAccess<MailWidgetCredentials>
  let cache: TodayGlanceCache?
  let now: () -> Date
  let fetch: (TodaySession, MailWidgetCredentials) async throws -> TodayGlance

  func load() async throws -> Result {
    guard let session = current() else { throw TodayReadFailure.signedOut }
    var fresh: TodayGlance?
    switch access(session.identity) {
    case .signedOut: throw TodayReadFailure.signedOut
    case .unavailable: throw TodayReadFailure.unavailable
    case .locked: break
    case .signedIn(let credentials):
      try session.requireCurrent(current())
      do {
        fresh = try await fetch(session, credentials)
      } catch let failure as TodayReadFailure {
        throw failure
      } catch {
        // A transport failure may use this generation's unexpired cache only.
      }
    }
    try session.requireCurrent(current())
    let locked: Bool
    switch access(session.identity) {
    case .signedIn: locked = false
    case .locked: locked = true
    case .signedOut: throw TodayReadFailure.signedOut
    case .unavailable: throw TodayReadFailure.unavailable
    }
    try session.requireCurrent(current())
    let time = now()
    guard var glance = fresh ?? cache?.read(identity: session.cacheKey),
      glance.isCurrent(at: time)
    else { throw locked ? TodayReadFailure.locked : TodayReadFailure.unavailable }
    glance.verdict = glance.effectiveVerdict(now: time, hostStale: fresh == nil)
    if fresh != nil {
      try? cache?.write(glance, identity: session.cacheKey)
    }
    try session.requireCurrent(current())
    return Result(session: session, glance: glance, stale: fresh == nil, locked: locked)
  }
}
