import Foundation

// The Today glance (`GET /v1/today/glance`, version 1; packages/domain/src/today-glance.ts) as the
// Mac widget and menu bar read it. Foundation only, so the widget extension compiles it as-is.
//
// Decoding tolerates unknown fields and unknown row kinds within version 1. Any other version is
// rejected as a whole, so an older Mac never renders a payload it does not understand.

struct TodayGlanceVerdict: Codable, Equatable {
  enum Kind: String, Codable {
    case needsYou = "needs_you"
    case clear, stale
    case notSetUp = "not_set_up"
    case noAccess = "no_access"
    /// A kind this build does not know. It shows as stale rather than failing the whole glance.
    case unknown
    init(from decoder: Decoder) throws {
      self = Kind(rawValue: try decoder.singleValueContainer().decode(String.self)) ?? .unknown
    }
    /// Kinds that are not about freshness: aging never turns them into "Last checked".
    var isSetupState: Bool { self == .notSetUp || self == .noAccess }
  }
  var kind: Kind
  var count: Int
  var lastCheckedAt: String?
  /// When stale with no time to name: the lagging workspace with no successful check.
  var uncheckedWorkspace: String? = nil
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
  var action: String
  var reason: String?
  var decisionRevision: String? = nil
  /// Who is waiting, for a mail row.
  var person: String? = nil
}

extension TodayGlanceItem {
  init(from decoder: Decoder) throws {
    let fields = try decoder.container(keyedBy: CodingKeys.self)
    id = try fields.decode(String.self, forKey: .id)
    workspace = try fields.decode(String.self, forKey: .workspace)
    kind = try fields.decode(String.self, forKey: .kind)
    recordId = try fields.decode(String.self, forKey: .recordId)
    title = try fields.decode(String.self, forKey: .title)
    context = try fields.decodeIfPresent(String.self, forKey: .context)
    urgency = try fields.decode(String.self, forKey: .urgency)
    at = try fields.decodeIfPresent(String.self, forKey: .at)
    path = try fields.decode(String.self, forKey: .path)
    action = try fields.decode(String.self, forKey: .action)
    reason = try fields.decodeIfPresent(String.self, forKey: .reason)
    person = try fields.decodeIfPresent(String.self, forKey: .person)
    // Only an absent field is legacy. Keep malformed or null revisions read-only through caching.
    if fields.contains(.decisionRevision) {
      decisionRevision = (try? fields.decode(String.self, forKey: .decisionRevision)) ?? ""
    }
  }
}
struct TodayGlanceChecklistItem: Codable, Equatable, Identifiable {
  var id: String
  var recordId: String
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
/// The coordinator's one line about the day.
struct TodayGlanceDay: Codable, Equatable {
  var sentence: String
}
/// Rows of one workspace that need the person beyond the ones listed.
struct TodayGlanceMore: Codable, Equatable {
  var workspace: String
  var count: Int
}
/// A yes or no question, listed or not. Only what counting needs, never its words.
struct TodayGlanceDecision: Codable, Equatable {
  var id: String
  var workspace: String
  var kind: String
}
struct TodayGlance: Codable, Equatable {
  static let supportedVersion = 1
  /// A cached glance older than this no longer speaks for now, even if the server called it clear.
  static let freshFor: TimeInterval = 900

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
  /// Timed events that have not started yet today, the next one included; nil from an older server.
  var eventsLeft: Int? = nil
  var more: [TodayGlanceMore]? = nil
  var day: TodayGlanceDay? = nil
  var decisions: [TodayGlanceDecision]? = nil

  private struct VersionProbe: Decodable { var version: Int }

  /// Decodes a version 1 glance, or nil for any other version or a malformed payload.
  static func decode(_ data: Data) -> TodayGlance? {
    guard let probe = try? JSONDecoder().decode(VersionProbe.self, from: data),
      probe.version == supportedVersion
    else { return nil }
    return try? JSONDecoder().decode(TodayGlance.self, from: data)
  }

  /// Both surfaces use the same absolute deadline, even when loading an older snapshot.
  var expiresAt: Date? { parseDate(generatedAt)?.addingTimeInterval(Self.freshFor) }

  func nextUpdate(after now: Date) -> Date? {
    let expiry = verdict.kind.isSetupState || verdict.kind == .stale ? nil : expiresAt
    return [expiry, parseDate(nextEvent?.startsAt)].compactMap { $0 }.filter { $0 > now }.min()
  }

  /// The verdict this surface may show at `now`. A glance the host could not refresh, or one older
  /// than fifteen minutes, is stale as of when it was generated: missing data never reads as clear.
  func effectiveVerdict(now: Date, hostStale: Bool) -> TodayGlanceVerdict {
    if verdict.kind.isSetupState || verdict.kind == .stale { return verdict }
    if verdict.kind == .unknown {
      return TodayGlanceVerdict(
        kind: .stale, count: verdict.count, lastCheckedAt: verdict.lastCheckedAt ?? generatedAt,
        uncheckedWorkspace: verdict.uncheckedWorkspace)
    }
    guard hostStale || expiresAt.map({ now >= $0 }) ?? true else {
      return verdict
    }
    return TodayGlanceVerdict(kind: .stale, count: verdict.count, lastCheckedAt: generatedAt)
  }

  var calendar: Calendar {
    var c = Calendar(identifier: .gregorian)
    c.timeZone = TimeZone(identifier: timeZone) ?? .current
    return c
  }

  /// Sources holding the verdict back, in payload order.
  var laggingSources: [TodayGlanceSource] {
    sources.filter { $0.coverage == "stale" || $0.coverage == "failed" }
  }

  /// The workspace setting a row belongs to: reminders and tasks are separate widget choices.
  static func privacyWorkspace(kind: String, workspace: String) -> String {
    kind == "reminder" ? "reminders" : workspace
  }

  /// Ambient storage keeps only the selected workspaces' titles. The verdict count stays whole, so
  /// a hidden row still counts toward "N things need you".
  func filtered(workspaces: [String]) -> TodayGlance {
    var copy = self
    func clip(_ value: String) -> String { String(value.prefix(240)) }
    copy.needsYou = needsYou.filter {
      $0.kind != "event"
        && workspaces.contains(Self.privacyWorkspace(kind: $0.kind, workspace: $0.workspace))
    }.prefix(5).map {
      var item = $0
      item.title = clip(item.title)
      item.context = item.context.map(clip)
      item.reason = item.reason.map(clip)
      return item
    }
    copy.checklist = checklist.filter {
      workspaces.contains(Self.privacyWorkspace(kind: $0.kind, workspace: "tasks"))
    }.prefix(3).map {
      var item = $0
      item.title = clip(item.title)
      return item
    }
    // Widget entries reconstruct the next commitment from Calendar's redacted answer.
    copy.nextEvent = nil
    copy.eventsLeft = nil
    // The day's sentence can name a person or a bill, which these choices can't take back out.
    copy.day = nil
    copy.more = more?.filter { workspaces.contains($0.workspace) }
    copy.decisions = decisions?.filter {
      workspaces.contains(Self.privacyWorkspace(kind: $0.kind, workspace: $0.workspace))
    }
    copy.money =
      workspaces.contains("finances")
      ? money.map { TodayGlanceMoney(text: clip($0.text), path: $0.path) } : nil
    return copy
  }
}

extension TodayGlance {
  /// The menu bar shows finance rows and the money line only when `NativeSnapshot.financesVisible`
  /// holds for this Mac's ambient (widget) workspaces, the same gate the Finance widgets use.
  /// Hidden rows still count toward the verdict.
  func hidingFinances() -> TodayGlance {
    var copy = self
    copy.needsYou = needsYou.filter { $0.workspace != "finances" }
    copy.money = nil
    copy.day = nil
    copy.more = more?.filter { $0.workspace != "finances" }
    copy.decisions = decisions?.filter { $0.workspace != "finances" }
    return copy
  }
}

/// The exact schedule choice shown on a widget. A tap must never adopt a newer revision.
struct TodayScheduleDecision: Equatable {
  let workspace: String
  let recordId: String
  let expectedRevision: String

  init?(workspace: String, recordId: String, expectedRevision: String?) {
    // WidgetKit can restore a button created before revisions were carried in the intent.
    let revision = expectedRevision ?? "1"
    guard workspace == "tasks" || workspace == "calendar",
      recordId.utf8.count == 36, UUID(uuidString: recordId) != nil,
      revision.range(of: #"\A[1-9][0-9]{0,18}\z"#, options: .regularExpression) != nil
    else { return nil }
    self.workspace = workspace
    self.recordId = recordId
    self.expectedRevision = revision
  }

  var id: String { "decision:\(workspace):\(recordId)" }

  func answerBody(accept: Bool) -> [String: String] {
    ["choice": accept ? "accept" : "decline", "expectedRevision": expectedRevision]
  }

  /// Only the loader publishes a new glance. A late receipt for this answer
  /// cannot replace a snapshot that already contains another device's Undo.
  func answer(
    accept: Bool, write: ([String: String]) async throws -> Data, reload: () -> Void
  ) async throws -> Bool {
    defer { reload() }
    let receipt = try await write(answerBody(accept: accept))
    return confirmed(by: receipt, accept: accept)
  }

  func confirmed(by data: Data, accept: Bool) -> Bool {
    struct Receipt: Decodable {
      var id, workspace, status, decisionRevision: String
    }
    // The owner returns its latest read. Another client may already have undone our answer.
    guard let result = try? JSONDecoder().decode(Receipt.self, from: data),
      result.id.utf8.count == 36, let receivedID = UUID(uuidString: result.id),
      let expectedID = UUID(uuidString: recordId), let revision = UInt64(expectedRevision)
    else { return false }
    return result.workspace == workspace && receivedID == expectedID
      && result.status == (accept ? "accepted" : "declined")
      && result.decisionRevision.count <= 19 && result.decisionRevision == String(revision + 1)
  }

  func isPending(in glance: TodayGlance) -> Bool {
    glance.needsYou.contains { glance.scheduleDecision(for: $0) == self }
  }
}

extension TodayGlance {
  func scheduleDecision(for row: TodayGlanceItem) -> TodayScheduleDecision? {
    guard agentConnected, verdict.kind == .needsYou,
      row.kind == "decision", row.action == "yes_no", row.path == "/reviews",
      let decision = TodayScheduleDecision(
        workspace: row.workspace, recordId: row.recordId, expectedRevision: row.decisionRevision),
      row.id == decision.id, needsYou.filter({ $0.id == row.id }) == [row],
      sources.filter({ $0.workspace == row.workspace }).map(\.coverage) == ["covered"]
    else { return nil }
    return decision
  }
}

#if os(macOS)
  extension NativeSnapshot {
    /// A widget entry can outlive its account. Scope record navigation to the owner
    /// that supplied the row. The host decodes query pairs as form data.
    func briefingURL(_ path: String) -> URL {
      var link = URLComponents()
      link.scheme = "nohmi"
      link.host = "open"
      link.queryItems = [
        URLQueryItem(name: "path", value: path),
        URLQueryItem(name: "serverUrl", value: serverUrl),
        URLQueryItem(name: "accountId", value: accountId),
      ]
      link.percentEncodedQuery = link.percentEncodedQuery?.replacingOccurrences(
        of: "+", with: "%2B")
      return link.url!
    }

    /// Apply only to the matching snapshot under the widget store lock. The server owns
    /// the next verdict, so a local completion must never manufacture an all-clear.
    mutating func applyBriefingCompletion(id: String, kind: String) {
      guard var updated = glance else { return }
      let before = updated.needsYou.count
      updated.needsYou.removeAll { $0.kind == kind && $0.recordId == id }
      let removed = before - updated.needsYou.count
      if removed > 0 {
        updated.verdict.count = max(0, updated.verdict.count - removed)
        todayGlanceStale = true
      }
      for index in updated.checklist.indices {
        let item = updated.checklist[index]
        if item.kind == kind && item.recordId == id { updated.checklist[index].done = true }
      }
      todayGlance = LenientTodayGlance(updated)
    }
  }
#endif

/// Embeds an optional glance in the host snapshot. A malformed or unsupported glance decodes to an
/// empty value instead of failing the whole snapshot, which also feeds notifications and the pet.
struct LenientTodayGlance: Codable, Equatable {
  var value: TodayGlance?
  init(_ value: TodayGlance?) { self.value = value }
  init(from decoder: Decoder) throws {
    let decoded = try? decoder.singleValueContainer().decode(TodayGlance.self)
    value = decoded?.version == TodayGlance.supportedVersion ? decoded : nil
  }
  func encode(to encoder: Encoder) throws {
    var container = encoder.singleValueContainer()
    if let value { try container.encode(value) } else { try container.encodeNil() }
  }
}

enum TodayGlanceText {
  private static func formatter(_ format: String, timeZone: String) -> DateFormatter {
    let f = DateFormatter()
    f.locale = Locale(identifier: "en_US_POSIX")
    f.timeZone = TimeZone(identifier: timeZone) ?? .current
    f.dateFormat = format
    return f
  }

  /// Mirrors `todayGlanceVerdictLine`: the one line every surface shows or speaks.
  static func verdictLine(_ verdict: TodayGlanceVerdict, timeZone: String, now: Date = Date())
    -> String
  {
    switch verdict.kind {
    case .needsYou:
      return verdict.count == 1 ? "1 thing needs you" : "\(verdict.count) things need you"
    case .clear: return "You're clear"
    case .notSetUp: return "Set up a workspace to start your briefing"
    case .noAccess: return "nohmi can't see your workspaces from here"
    case .stale, .unknown:
      guard let checked = parseDate(verdict.lastCheckedAt) else {
        return verdict.uncheckedWorkspace.map { "Couldn't check \(workspaceName($0))" }
          ?? "Not checked yet"
      }
      let time = formatter("h:mm", timeZone: timeZone).string(from: checked)
      return "Last checked \(dayWords(checked, now: now, timeZone: timeZone))\(time)"
    }
  }

  /// "" for today, "yesterday " for the day before, otherwise "Dec 5 ", in the person's zone.
  static func dayWords(_ checked: Date, now: Date, timeZone: String) -> String {
    var calendar = Calendar(identifier: .gregorian)
    calendar.timeZone = TimeZone(identifier: timeZone) ?? .current
    if calendar.isDate(checked, inSameDayAs: now) { return "" }
    if let yesterday = calendar.date(byAdding: .day, value: -1, to: now),
      calendar.isDate(checked, inSameDayAs: yesterday)
    {
      return "yesterday "
    }
    return formatter("MMM d", timeZone: timeZone).string(from: checked) + " "
  }

  /// "9:40 AM" in the person's time zone, matching the server's context lines.
  static func time(_ raw: String?, timeZone: String) -> String? {
    parseDate(raw).map { formatter("h:mm a", timeZone: timeZone).string(from: $0) }
  }

  /// Leave-by when nohmi has a travel estimate, otherwise the start.
  static func nextEventWhen(_ event: TodayGlanceNextEvent, timeZone: String) -> String {
    if let leave = time(event.leaveBy, timeZone: timeZone) { return "Leave by \(leave)" }
    return time(event.startsAt, timeZone: timeZone) ?? ""
  }

  static func workspaceName(_ workspace: String) -> String {
    switch workspace {
    case "tasks": return "Tasks"
    case "calendar": return "Calendar"
    case "mail": return "Mail"
    case "finances": return "Finances"
    default: return workspace.prefix(1).uppercased() + workspace.dropFirst()
    }
  }

  /// One line per source for the menu bar; sources the caller cannot read are omitted.
  static func sourceLine(_ source: TodayGlanceSource, timeZone: String) -> String? {
    let name = workspaceName(source.workspace)
    let checked = time(source.checkedAt, timeZone: timeZone)
    switch source.coverage {
    case "covered": return "\(name) · checked \(checked ?? "recently")"
    case "stale":
      return checked.map { "\(name) · last checked \($0)" } ?? "\(name) · not checked yet"
    case "failed": return "\(name) · check failed, open nohmi to repair"
    case "not_connected": return "\(name) · not connected"
    default: return nil
    }
  }

  /// A short footer naming what holds the verdict back, or nil when everything is covered.
  static func coverageHint(_ glance: TodayGlance, effective: TodayGlanceVerdict) -> String? {
    let lagging = glance.laggingSources
    if !lagging.isEmpty {
      let failed = lagging.filter { $0.coverage == "failed" }.map { workspaceName($0.workspace) }
      if !failed.isEmpty { return "\(failed.joined(separator: ", ")) needs attention" }
      return
        "\(lagging.map { workspaceName($0.workspace) }.joined(separator: ", ")) not checked recently"
    }
    return effective.kind == .stale ? "May be outdated · Open nohmi" : nil
  }

  static func clipped(_ text: String, to limit: Int) -> String {
    text.count <= limit ? text : String(text.prefix(limit - 1)) + "…"
  }
}

/// What the menu bar item shows. Rust renders it into the tray; Swift owns the wording so the
/// widget and the menu bar never disagree. The dropdown comes in sections so a shared menu bar
/// builder can put Calendar's events between `top` and `bottom` and leave out `nextEvent`.
struct TodayMenuModel: Codable, Equatable {
  struct Item: Codable, Equatable {
    /// `text` (inert), `link` (opens `path` in the app) or `separator`.
    var kind: String
    var text: String
    var path: String?
    static let separator = Item(kind: "separator", text: "", path: nil)
    static func text(_ text: String) -> Item { Item(kind: "text", text: text, path: nil) }
    static func link(_ text: String, _ path: String) -> Item {
      Item(kind: "link", text: text, path: path)
    }
  }
  /// The count beside the icon: a number when things need you, a dash when stale, else empty.
  var title: String
  var tooltip: String
  /// The verdict line and up to five needs-you rows.
  var top: [Item]
  /// Today's own next-event row, shown only when no Calendar section is present.
  var nextEvent: Item?
  /// Money, handled count, per-source last checks and Open Today.
  var bottom: [Item]

  static let signedOut = TodayMenuModel(
    title: "", tooltip: "nohmi", top: [], nextEvent: nil, bottom: [])
  static let staleMark = "–"
  static let rowLimit = 72

  /// Test helper: the dropdown as the Rust composer lays it out with no Calendar rows
  /// (`today_menu::compose_menu`). Production renders the sections in Rust, not this list.
  var items: [Item] {
    guard !top.isEmpty || !bottom.isEmpty else { return [] }
    var result: [Item] = []
    for item in top + [.separator] + (nextEvent.map { [$0] } ?? []) + bottom {
      if item == .separator, result.last == nil || result.last == .separator { continue }
      result.append(item)
    }
    if result.last == .separator { result.removeLast() }
    return result
  }

  static func make(glance: TodayGlance?, hostStale: Bool, now: Date) -> TodayMenuModel {
    guard let glance else { return signedOut }
    let zone = glance.timeZone
    let verdict = glance.effectiveVerdict(now: now, hostStale: hostStale)
    let line = TodayGlanceText.verdictLine(verdict, timeZone: zone, now: now)
    let title: String
    switch verdict.kind {
    case .needsYou: title = verdict.count > 99 ? "99+" : "\(verdict.count)"
    case .stale, .unknown: title = staleMark
    case .clear, .notSetUp, .noAccess: title = ""
    }
    var top: [Item] = [.text(line)]
    for row in glance.needsYou.prefix(5) {
      let text = [row.title, row.context].compactMap { $0 }.filter { !$0.isEmpty }
        .joined(separator: " · ")
      top.append(.link(TodayGlanceText.clipped(text, to: rowLimit), row.path))
    }
    let hidden = verdict.count - min(glance.needsYou.count, 5)
    if !verdict.kind.isSetupState, hidden > 0 {
      top.append(.link("\(hidden) more in nohmi", "/today"))
    }
    var next: Item?
    if let event = glance.nextEvent, (parseDate(event.endsAt) ?? .distantFuture) > now {
      let when = TodayGlanceText.nextEventWhen(event, timeZone: zone)
      next = .link(
        TodayGlanceText.clipped("Next: \(event.title) · \(when)", to: rowLimit), event.path)
    }
    var bottom: [Item] = []
    if let money = glance.money {
      bottom.append(.link(TodayGlanceText.clipped(money.text, to: rowLimit), money.path))
    }
    if glance.handledCount > 0 { bottom.append(.text("Handled for you: \(glance.handledCount)")) }
    let sources = glance.sources.compactMap { TodayGlanceText.sourceLine($0, timeZone: zone) }
    if !sources.isEmpty { bottom += [.separator] + sources.map(Item.text) }
    bottom += [.separator, .link("Open Today", "/today")]
    return TodayMenuModel(
      title: title, tooltip: "nohmi · \(line)", top: top, nextEvent: next, bottom: bottom)
  }

  var json: [String: Any] {
    (try? JSONSerialization.jsonObject(with: JSONEncoder().encode(self))) as? [String: Any] ?? [:]
  }
}
