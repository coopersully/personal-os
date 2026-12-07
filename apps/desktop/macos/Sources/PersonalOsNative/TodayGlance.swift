import Foundation

// The Today glance (`GET /v1/today/glance`, version 1) as widgets and App Intents read it. The
// schema is packages/domain/src/today-glance.ts. Foundation only, so the same file builds into the
// Mac package (and its tests) and, through a symlink, the iPhone widget target and app.

struct TodayGlanceVerdict: Codable, Equatable {
  /// `needs_you`, `clear`, `stale` or `not_set_up`. Anything else reads as stale: never clear.
  var kind: String
  var count: Int
  var lastCheckedAt: String?
}
struct TodayGlanceItem: Codable, Equatable, Identifiable {
  var id: String
  var workspace: String
  var kind: String
  var recordId: String
  var title: String
  var context: String?
  var urgency: String
  var at: String?
  var path: String
  /// `complete`, `yes_no` or `open`.
  var action: String
  var reason: String?
}
struct TodayGlanceChecklistItem: Codable, Equatable, Identifiable {
  var id: String
  var recordId: String
  /// `task` or `reminder`.
  var kind: String
  var title: String
  var done: Bool
  var path: String
}
struct TodayGlanceNextEvent: Codable, Equatable {
  var recordId: String
  var title: String
  var startsAt: String
  var endsAt: String
  var location: String?
  var leaveBy: String?
  var path: String
}
struct TodayGlanceMoney: Codable, Equatable {
  var text: String
  var path: String
}
struct TodayGlanceSource: Codable, Equatable {
  var workspace: String
  var coverage: String
  var checkedAt: String?
}
struct TodayGlance: Codable, Equatable {
  static let supportedVersion = 1
  var version: Int
  var verdict: TodayGlanceVerdict
  var needsYou: [TodayGlanceItem]
  var checklist: [TodayGlanceChecklistItem]
  var nextEvent: TodayGlanceNextEvent?
  var money: TodayGlanceMoney?
  var handledCount: Int
  var sources: [TodayGlanceSource]
  var agentConnected: Bool
  var timeZone: String
  var generatedAt: String

  /// Decodes the API's `{ "glance": … }` body or a bare glance, refusing other versions. Unknown
  /// fields are ignored: the server adds optional fields within a version.
  static func decode(_ data: Data) throws -> TodayGlance {
    struct Envelope: Decodable { var glance: TodayGlance }
    struct Version: Decodable { var version: Int }
    struct VersionEnvelope: Decodable { var glance: Version }
    let decoder = JSONDecoder()
    // Check the version first, so a future glance is refused as outdated, not as malformed.
    let version =
      (try? decoder.decode(VersionEnvelope.self, from: data).glance.version)
      ?? (try? decoder.decode(Version.self, from: data).version)
    guard version == supportedVersion else {
      throw NativeError.message("Update nohmi to read this Today summary")
    }
    if let wrapped = try? decoder.decode(Envelope.self, from: data) { return wrapped.glance }
    return try decoder.decode(TodayGlance.self, from: data)
  }

  /// The person's planning time zone, else the device's.
  var zone: TimeZone { TimeZone(identifier: timeZone) ?? .current }
}

/// An in-app path from the glance as a `personal-os://` link. Glance paths are web paths such as
/// `/mail?thread=…`; the app's link handler maps record links to their native screens.
func todayLinkURL(_ path: String) -> URL {
  let root = URL(string: "personal-os:///")!
  guard path.hasPrefix("/"), !path.hasPrefix("//"), path != "/" else { return root }
  return URL(string: "personal-os:/" + path) ?? root
}
/// Opens Today on its due ritual. The ritual card (a later slice) reads `ritual=due`.
let todayCheckInURL = URL(string: "personal-os://today?ritual=due")!
let todayURL = URL(string: "personal-os://today")!

/// The words every Today glance surface shows or speaks. Mirrors `todayGlanceVerdictLine` in
/// packages/domain/src/today-glance.ts exactly.
enum TodayGlanceText {
  /// "6:10": hour and minute in the glance's time zone, without AM or PM.
  static func clock(_ raw: String?, timeZone: TimeZone) -> String? {
    guard let at = parseDate(raw) else { return nil }
    let f = DateFormatter()
    f.locale = Locale(identifier: "en_US_POSIX")
    f.timeZone = timeZone
    f.dateFormat = "h:mm"
    return f.string(from: at)
  }
  /// "3:00 PM", for speech.
  static func spokenClock(_ raw: String?, timeZone: TimeZone) -> String? {
    guard let at = parseDate(raw) else { return nil }
    let f = DateFormatter()
    f.locale = Locale(identifier: "en_US_POSIX")
    f.timeZone = timeZone
    f.dateFormat = "h:mm a"
    return f.string(from: at)
  }

  /// "1 thing needs you", "2 things need you", "You're clear", "Last checked 6:10" or
  /// "Set up a workspace to start your briefing".
  static func verdictLine(_ verdict: TodayGlanceVerdict, timeZone: TimeZone) -> String {
    switch verdict.kind {
    case "needs_you":
      return verdict.count == 1 ? "1 thing needs you" : "\(verdict.count) things need you"
    case "clear": return "You're clear"
    case "not_set_up": return "Set up a workspace to start your briefing"
    default:
      // `stale`, and any kind this version does not know: never a verdict nohmi cannot vouch for.
      guard let time = clock(verdict.lastCheckedAt, timeZone: timeZone) else {
        return "Not checked yet"
      }
      return "Last checked \(time)"
    }
  }
  static func verdictLine(_ glance: TodayGlance) -> String {
    verdictLine(glance.verdict, timeZone: glance.zone)
  }

  /// The compact count a Lock Screen shows: "2 need you", "1 needs you", "You're clear",
  /// "Last checked 6:10". Counts only; never a title.
  static func compactVerdict(_ glance: TodayGlance) -> String {
    switch glance.verdict.kind {
    case "needs_you":
      return glance.verdict.count == 1 ? "1 needs you" : "\(glance.verdict.count) need you"
    case "not_set_up": return "Set up nohmi"
    default: return verdictLine(glance)
    }
  }

  /// When the next event needs the person: leave-by when nohmi knows it, else the start.
  static func nextTime(_ event: TodayGlanceNextEvent, timeZone: TimeZone) -> String? {
    if let leave = clock(event.leaveBy, timeZone: timeZone) { return "leave \(leave)" }
    return clock(event.startsAt, timeZone: timeZone).map { "next \($0)" }
  }

  /// The Lock Screen's one line: "2 need you · next 3:00". With titles turned on, the next event
  /// is named: "2 need you · Standup 3:00".
  static func lockLine(_ glance: TodayGlance, showTitles: Bool) -> String {
    var parts = [compactVerdict(glance)]
    if let event = glance.nextEvent {
      if showTitles, let start = clock(event.leaveBy ?? event.startsAt, timeZone: glance.zone) {
        parts.append("\(event.title) \(start)")
      } else if let time = nextTime(event, timeZone: glance.zone) {
        parts.append(time)
      }
    }
    return parts.joined(separator: " · ")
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
    if glance.verdict.kind == "stale", glance.verdict.count > 0 {
      sentences.append(
        glance.verdict.count == 1
          ? "1 thing needs you so far." : "\(glance.verdict.count) things need you so far.")
    }
    guard showTitles, !glance.needsYou.isEmpty else { return sentences.joined(separator: " ") }
    let spoken = glance.needsYou.prefix(3).map(\.title)
    sentences.append(listSentence(Array(spoken)))
    let more = glance.verdict.count - spoken.count
    if more > 0 { sentences.append("And \(more) more.") }
    return sentences.joined(separator: " ")
  }

  /// "Play my nohmi briefing": about twenty seconds. Verdict, up to three items, the next event,
  /// the money line and what was handled. Titles, event names and money stay out unless allowed.
  static func briefingSpoken(_ glance: TodayGlance, showTitles: Bool) -> String {
    var sentences = [needsYouSpoken(glance, showTitles: showTitles)]
    if let event = glance.nextEvent,
      let start = spokenClock(event.startsAt, timeZone: glance.zone)
    {
      let leave = spokenClock(event.leaveBy, timeZone: glance.zone).map { ", leave by \($0)" } ?? ""
      sentences.append(
        showTitles ? "Next, \(event.title) at \(start)\(leave)." : "Your next event is at \(start)\(leave).")
    }
    if showTitles, let money = glance.money {
      let line = money.text.trimmingCharacters(in: .whitespacesAndNewlines)
      if !line.isEmpty { sentences.append(line.hasSuffix(".") ? line : line + ".") }
    }
    if glance.handledCount > 0 {
      sentences.append(
        glance.handledCount == 1
          ? "nohmi handled 1 thing for you." : "nohmi handled \(glance.handledCount) things for you.")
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
      let entry = try? JSONDecoder().decode(Entry.self, from: data), entry.identity == identity
    else { return nil }
    return entry.glance
  }
  func write(_ glance: TodayGlance, identity: String) throws {
    let data = try JSONEncoder().encode(Entry(identity: identity, glance: glance))
    try data.write(to: url, options: [.atomic, .completeFileProtectionUntilFirstUserAuthentication])
  }
  /// Drops one row after the person acted on it from a widget, so the next render never shows
  /// it again while the server catches up.
  func remove(recordId: String, identity: String) {
    guard var glance = read(identity: identity) else { return }
    let before = glance.needsYou.count
    glance.needsYou.removeAll { $0.recordId == recordId }
    if glance.needsYou.count < before, glance.verdict.kind == "needs_you" {
      glance.verdict.count = max(0, glance.verdict.count - 1)
      // Only a fresh read may say clear: an emptied cache shows when it was last checked.
      if glance.verdict.count == 0 { glance.verdict.kind = "stale" }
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
