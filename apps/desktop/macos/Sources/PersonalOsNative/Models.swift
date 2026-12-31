import CryptoKit
import Foundation

private let nativePrefix = "personal-os."

enum NativePreference: String, CaseIterable {
  case serverFingerprint = "native.serverFingerprint"
  case identityFingerprint = "native.identityFingerprint"
  case notificationLedger = "notificationLedger.v1"

  var key: String { nativePrefix + rawValue }

  static func loadNotificationLedger(in defaults: UserDefaults) -> [String: Double] {
    let saved = (defaults.dictionary(forKey: notificationLedger.key) as? [String: Double]) ?? [:]
    return Dictionary(saved.map { (canonicalNotificationID($0.key), $0.value) }, uniquingKeysWith: max)
  }

  static func saveNotificationLedger(_ entries: [String: Double], in defaults: UserDefaults) {
    defaults.set(entries, forKey: notificationLedger.key)
  }

  static func migrate(
    in defaults: UserDefaults,
    domain: String = Bundle.main.bundleIdentifier ?? "app.personal-os.desktop"
  ) {
    let values = defaults.persistentDomain(forName: domain) ?? [:]
    for preference in allCases {
      let candidates = values.keys.filter { key in
        let parts = key.split(separator: ".", maxSplits: 1)
        return key != preference.key && parts.count == 2 && parts[1] == preference.rawValue
      }
      // A single previous notification ledger remains authoritative, even after a logout.
      if candidates.count == 1, let previousKey = candidates.first, let previous = values[previousKey] {
        if preference == .notificationLedger {
          if let ledger = previous as? [String: Double] {
            saveNotificationLedger(ledger, in: defaults)
            defaults.removeObject(forKey: previousKey)
          }
        } else if let fingerprint = previous as? String {
          if defaults.object(forKey: preference.key) == nil {
            defaults.set(fingerprint, forKey: preference.key)
          }
          defaults.removeObject(forKey: previousKey)
        }
      }
      if preference != .notificationLedger,
        let fingerprint = defaults.string(forKey: preference.key), !fingerprint.hasPrefix(nativePrefix)
      {
        let parts = fingerprint.split(separator: ".", maxSplits: 1)
        if parts.count == 2, parts[1].count == 64,
          parts[1].allSatisfy({ "0123456789abcdef".contains($0) })
        {
          defaults.set(nativePrefix + parts[1], forKey: preference.key)
        }
      }
    }
  }
}

struct NotificationPreferences: Codable, Equatable {
  var enabled = false
  var tasks = true
  var reminders = true
  var calendar = true
  var mail = false
  var advanceMinutes = 10
  var sound = true
  var preview = false
  var quietStart: String?
  var quietEnd: String?
  var mailAccountIds: [String] = []
  var calendarIds: [String] = []
}
/// Device-local settings shared with the WidgetKit snapshot reader.
struct ActiveReminderInteractions: Codable, Equatable {
  var shake = true
  var sensitivity = "medium"
  var snapping = true
  var guides = true
  var autoLock = false
  var sounds = true
  var volume = 0.35
  var reducedMotion = false
  var returnCards = true
  var startingDisplay: String = "pointer"
  var anchor: String = "top-right"
  var edgeSpacing: Double = 12
  var rememberPositions: Bool = true
  var magnet: String = "eager"
  var arrivalVolume: Double = 1
  var completionVolume: Double = 1
  var interactionVolume: Double = 1
  var textScale: String = "standard"
  var titleLines: String = "one"
  var respectFocus = false
  var countdown: String = "minutes"
  init() {}
  enum CodingKeys: String, CodingKey {
    case respectFocus, shake, sensitivity, snapping, guides, autoLock, sounds, volume,
      reducedMotion, returnCards, startingDisplay, anchor, edgeSpacing, rememberPositions, magnet,
      arrivalVolume, completionVolume, interactionVolume, textScale, titleLines, countdown
  }
  init(from decoder: Decoder) throws {
    let values = try decoder.container(keyedBy: CodingKeys.self)
    respectFocus = try values.decodeIfPresent(Bool.self, forKey: .respectFocus) ?? false
    shake = try values.decodeIfPresent(Bool.self, forKey: .shake) ?? true
    sensitivity = try values.decodeIfPresent(String.self, forKey: .sensitivity) ?? "medium"
    snapping = try values.decodeIfPresent(Bool.self, forKey: .snapping) ?? true
    guides = try values.decodeIfPresent(Bool.self, forKey: .guides) ?? true
    autoLock = try values.decodeIfPresent(Bool.self, forKey: .autoLock) ?? false
    sounds = try values.decodeIfPresent(Bool.self, forKey: .sounds) ?? true
    volume = try values.decodeIfPresent(Double.self, forKey: .volume) ?? 0.35
    reducedMotion = try values.decodeIfPresent(Bool.self, forKey: .reducedMotion) ?? false
    returnCards = try values.decodeIfPresent(Bool.self, forKey: .returnCards) ?? true
    startingDisplay = try values.decodeIfPresent(String.self, forKey: .startingDisplay) ?? "pointer"
    anchor = try values.decodeIfPresent(String.self, forKey: .anchor) ?? "top-right"
    edgeSpacing = try values.decodeIfPresent(Double.self, forKey: .edgeSpacing) ?? 12
    rememberPositions = try values.decodeIfPresent(Bool.self, forKey: .rememberPositions) ?? true
    magnet = try values.decodeIfPresent(String.self, forKey: .magnet) ?? "eager"
    arrivalVolume = try values.decodeIfPresent(Double.self, forKey: .arrivalVolume) ?? 1
    completionVolume = try values.decodeIfPresent(Double.self, forKey: .completionVolume) ?? 1
    interactionVolume = try values.decodeIfPresent(Double.self, forKey: .interactionVolume) ?? 1
    textScale = try values.decodeIfPresent(String.self, forKey: .textScale) ?? "standard"
    titleLines = try values.decodeIfPresent(String.self, forKey: .titleLines) ?? "one"
    countdown = try values.decodeIfPresent(String.self, forKey: .countdown) ?? "minutes"
  }
}

struct NativeSettings: Codable {
  var serverUrl: String
  var launchAtLogin: Bool
  var petEnabled: Bool
  var petColor: String
  var petScale: Double? = nil
  var petTaskWindow: String? = nil
  var petReminderWindow: String? = nil
  var petFinanceWindow: String? = nil
  var petTasksIncludeOverdue: Bool? = nil
  var petRemindersIncludeOverdue: Bool? = nil
  var petShowRituals: Bool? = nil
  var petShooEnabled: Bool? = nil
  var petShooSensitivity: String? = nil
  var petSleepEnabled: Bool? = nil
  var petSleepAfterSeconds: Double? = nil
  var petWorkspaces: [String]
  var widgetWorkspaces: [String]?
  var activeRemindersEnabled: Bool? = nil
  var activeCardInteractions: ActiveReminderInteractions? = nil
  var notifications: NotificationPreferences
  /// The workspaces the widgets may show. The menu bar shows titles from every workspace except
  /// Finances, which follows financesVisible over these workspaces.
  var ambientWorkspaces: [String] { widgetWorkspaces ?? ["tasks", "reminders", "calendar"] }
}
struct WorkItem: Codable, Identifiable {
  var id: String
  var title: String
  var dueAt: String?
  var status: String?
  var completedAt: String?
  var scheduledAt: String? = nil
  var revision: Int? = nil
  var updatedAt: String? = nil
  var lifecycle: String? = nil
  var deletedAt: String? = nil
  var active: Bool {
    completedAt == nil && deletedAt == nil && (lifecycle == nil || lifecycle == "open")
      && !["completed", "done", "cancelled", "canceled", "deleted", "archived"].contains(
        status ?? "")
  }
}
struct CalendarItem: Codable, Identifiable {
  var id: String
  var title: String
  var startsAt: String
  var endsAt: String
  var allDay: Bool
  var conferenceUrl: String?
  var calendarId: String
  var provider: String? = nil
  var status: String
  var active: Bool { !["cancelled", "canceled", "deleted", "declined"].contains(status) }
}
struct NativeSnapshot: Codable {
  var schemaVersion: Int
  var serverUrl: String
  var accountId: String
  var generatedAt: String
  var timeZone: String
  var tasks: [WorkItem]
  var reminders: [WorkItem]
  var events: [CalendarItem]
  var financeSummary: String?
  var stale: Bool
  /// The Today glance from `/v1/today/glance`, absent for servers that do not serve it yet.
  var todayGlance: LenientTodayGlance? = nil
  /// Set when the host reused an earlier glance because the latest read failed. Only the glance is
  /// behind; the rest of this snapshot is fresh, so `stale` stays false for tasks and reminders.
  var todayGlanceStale: Bool? = nil
  var glance: TodayGlance? { todayGlance?.value }
  /// Never trust the general glance's event, including in files from earlier hosts.
  /// Calendar already picked and redacted eligible occurrences. Its ID is eventID|start.
  func briefing(at now: Date) -> TodayGlance? {
    guard var result = glance else { return nil }
    result.needsYou.removeAll { $0.kind == "event" }
    result.nextEvent = nil
    if let calendarToday, calendarToday.at(now).hasCompleteAvailability {
      let moment = calendarToday.at(now)
      result.eventsLeft =
        (moment.next == nil ? 0 : 1)
        + moment.rows.filter {
          if case .event(let event) = $0 { return event.canBeNext }
          return false
        }.count
    }
    if let event = calendarToday?.at(now).next, let end = event.end, end > now,
      let separator = event.id.lastIndex(of: "|"),
      separator != event.id.startIndex
    {
      let id = String(event.id[..<separator])
      var route = URLComponents()
      route.path = "/calendar"
      route.queryItems = [URLQueryItem(name: "event", value: id)]
      result.nextEvent = TodayGlanceNextEvent(
        recordId: id, title: event.title, startsAt: event.startsAt, endsAt: event.endsAt,
        location: nil, leaveBy: nil, path: route.string ?? "/calendar")
    }
    return result
  }

  /// Reserve space for the verdict deadline even on a day with many Calendar boundaries.
  func widgetDates(from now: Date) -> [Date] {
    var dates = [now, now.addingTimeInterval(TodayGlance.freshFor)]
    if let midnight = calendar.date(byAdding: .day, value: 1, to: calendar.startOfDay(for: now)) {
      dates.append(midnight)
    }
    if let expiry = glance?.expiresAt, expiry > now { dates.append(expiry) }
    if let calendarToday { dates += calendarToday.boundaries(after: now).prefix(20) }
    return Array(Set(dates)).sorted()
  }

  /// Reserve the Calendar widget's freshness cutoffs and local midnight before filling
  /// the remaining timeline slots with the earliest event and free-block boundaries.
  func calendarWidgetDates(from now: Date) -> [Date] {
    let midnight = calendar.dateInterval(of: .day, for: now)?.end ?? now.addingTimeInterval(86400)
    var dates: Set<Date> = [now, midnight]
    for stamp in [generatedAt, calendarToday?.generatedAt] {
      if let expiry = parseDate(stamp)?.addingTimeInterval(900), expiry > now, expiry < midnight {
        dates.insert(expiry)
      }
    }
    for boundary in calendarToday?.boundaries(after: now) ?? [] {
      guard dates.count < 60, boundary < midnight else { break }
      dates.insert(boundary)
    }
    return dates.sorted()
  }

  func widgetSnapshot(workspaces: [String]) -> NativeSnapshot {
    var copy = filtered(workspaces: workspaces)
    // Notifications still need the full daily brief. WidgetKit only uses Calendar now.
    copy.events = []
    return copy
  }

  /// Whether the glance must read as stale: the whole snapshot is, or the glance was reused.
  var glanceStale: Bool { stale || todayGlanceStale == true }
  /// The calendar today answer for the Calendar now widget; nil when it could not be read.
  var calendarToday: CalendarNow? = nil
  /// Whether the workspace filter that produced this copy includes Finances. The host sets it
  /// only through `filtered(workspaces:)`, so an App Group snapshot without it (written by an
  /// earlier build, or never filtered) keeps Finance widgets closed rather than guessing.
  var financesVisible: Bool? = nil
  /// Whether that filter includes Tasks, for the Habits widget, which reads its own page. Nil until
  /// this build has published once.
  var tasksVisible: Bool? = nil
  /// Every workspace that filter includes, for the Decisions widget, which reads its own page. Nil
  /// until this build has published once.
  var visibleWorkspaces: [String]? = nil
  /// Local to widget storage. Retain only versions the host is still replaying.
  var completedChecklistVersions: Set<String>? = nil
  /// Issued by the App Group store for one uninterrupted period of opt-in.
  var financeGeneration: UUID? = nil
  var financeIdentity: String? {
    guard financesVisible == true, let financeGeneration else { return nil }
    return "\(identity)|\(financeGeneration)"
  }
  /// The one Finances privacy gate for ambient surfaces: Finance widgets, the Today glance widget
  /// and the menu bar all show money only when Finances is among the ambient workspaces.
  static func financesVisible(in workspaces: [String]) -> Bool { workspaces.contains("finances") }
  var identity: String { "\(serverUrl)|\(accountId)" }
  var calendar: Calendar {
    var c = Calendar(identifier: .gregorian)
    c.timeZone = TimeZone(identifier: timeZone) ?? .current
    return c
  }
  func dueToday(_ items: [WorkItem], now: Date) -> [WorkItem] {
    items.filter {
      $0.active && parseDate($0.dueAt).map { calendar.isDate($0, inSameDayAs: now) } == true
    }.sorted { ($0.dueAt ?? "") < ($1.dueAt ?? "") }
  }
  func overdue(_ items: [WorkItem], now: Date) -> [WorkItem] {
    items.filter {
      $0.active && parseDate($0.dueAt).map { $0 < calendar.startOfDay(for: now) } == true
    }
  }
  func todayEvents(now: Date) -> [CalendarItem] {
    let start = calendar.startOfDay(for: now)
    let end = calendar.date(byAdding: .day, value: 1, to: start)!
    var seen = Set<String>()
    return events.filter {
      $0.active && seen.insert($0.id).inserted && (parseDate($0.startsAt) ?? .distantFuture) < end
        && (parseDate($0.endsAt) ?? .distantPast) > start
    }.sorted { $0.startsAt < $1.startsAt }
  }
  func filtered(workspaces: [String], now: Date = Date()) -> NativeSnapshot {
    var copy = self
    if !workspaces.contains("tasks") { copy.tasks = [] }
    if !workspaces.contains("reminders") { copy.reminders = [] }
    if !workspaces.contains("calendar") {
      copy.events = []
      copy.calendarToday = nil
    }
    if !workspaces.contains("finances") { copy.financeSummary = nil }
    copy.financesVisible = Self.financesVisible(in: workspaces)
    copy.tasksVisible = workspaces.contains("tasks")
    copy.visibleWorkspaces = workspaces
    // Ambient storage is bounded, even if the API accidentally returns its entire history.
    let day = calendar.dateInterval(of: .day, for: now)!
    func prioritized(_ items: [WorkItem]) -> [WorkItem] {
      items.map { ($0, $0.checklistOrder(day: day)) }
        .sorted { $0.1 < $1.1 }.prefix(100).map { $0.0 }
    }
    copy.tasks = prioritized(copy.tasks)
    copy.reminders = prioritized(copy.reminders)
    copy.events = Array(copy.events.prefix(100))
    copy.tasks = copy.tasks.map {
      var x = $0
      x.title = String(x.title.prefix(240))
      return x
    }
    copy.reminders = copy.reminders.map {
      var x = $0
      x.title = String(x.title.prefix(240))
      return x
    }
    copy.events = copy.events.map {
      var x = $0
      x.title = String(x.title.prefix(240))
      return x
    }
    copy.financeSummary = copy.financeSummary.map { String($0.prefix(240)) }
    copy.todayGlance = glance.map { LenientTodayGlance($0.filtered(workspaces: workspaces)) }
    return copy
  }
}
/// The API's calendar today answer as the desktop app stored it (redacted, so a private event
/// is titled "Busy"). Next, free time and day checks come from the API; `at(_:)` only picks
/// what is current at a timeline entry's date, so the widget stays right between refreshes.
/// The iPhone widget extension mirrors this model and `at(_:)` in
/// `apps/mobile/targets/widgets/_shared/CalendarToday.swift`; change both together.
struct CalendarNow: Codable, Equatable {
  struct Coverage: Codable, Equatable {
    var complete: Bool
    var reasons: [String]
  }
  struct Event: Codable, Equatable, Identifiable {
    var id: String
    var title: String
    var startsAt: String
    var endsAt: String
    var joinUrl: String? = nil
    /// The API's mark for an event that can be the next commitment (busy, own calendar, not
    /// cancelled); absent in answers saved before it existed.
    var countsAsNext: Bool? = nil
    var canBeNext: Bool { countsAsNext ?? true }
    var start: Date? { parseDate(startsAt) }
    var end: Date? { parseDate(endsAt) }
  }
  struct Span: Codable, Equatable {
    var startsAt: String
    var endsAt: String
    var minutes: Int
    var start: Date? { parseDate(startsAt) }
    var end: Date? { parseDate(endsAt) }
  }
  struct Meal: Codable, Equatable {
    var meal: String
    var endsAt: String
    var hasRoom: Bool
  }
  enum Row: Equatable, Identifiable {
    case event(Event)
    /// A free block; `minutes` is what is left of it at the entry date.
    case free(until: Date, minutes: Int)
    var id: String {
      switch self {
      case .event(let e): return "event:\(e.id)"
      case .free(let until, _): return "free:\(until.timeIntervalSince1970)"
      }
    }
  }
  enum Flag: Equatable {
    case noMealRoom(String)
    case noBreak(minutes: Int, until: Date)
  }
  struct Moment: Equatable {
    var now: [Event]
    var next: Event?
    var rows: [Row]
    var flag: Flag?
    var hasCompleteAvailability: Bool
    var noNextLabel: String {
      hasCompleteAvailability ? "no upcoming commitments shown" : "availability unconfirmed"
    }
    var nothingLeft: Bool { now.isEmpty && next == nil }
    /// The running event the headline names: the person's own, never someone else's.
    var current: Event? { now.last { $0.canBeNext } }
  }
  var generatedAt: String
  var timeZone: String
  var date: String
  var next: Event?
  var happeningNow: [Event]
  var later: [Event]
  var freeBlocks: [Span]
  var meals: [Meal]
  var overload: Span?
  var nothingLeft: Bool
  // Snapshots from earlier hosts lack coverage, even if they contain free blocks.
  var coverage: Coverage? = nil

  /// Event starts and ends, free block edges and check deadlines still ahead of `now`.
  func boundaries(after now: Date) -> [Date] {
    let events = happeningNow + (next.map { [$0] } ?? []) + later
    let dates =
      events.flatMap { [$0.start, $0.end] } + freeBlocks.flatMap { [$0.start, $0.end] }
      + meals.map { parseDate($0.endsAt) } + [overload?.end]
    return Array(Set(dates.compactMap { $0 }.filter { $0 > now })).sorted()
  }

  func at(_ date: Date, stale: Bool = false) -> Moment {
    let confirmed = !stale && coverage?.complete == true
    var seen = Set<String>()
    let events = (happeningNow + (next.map { [$0] } ?? []) + later).filter {
      seen.insert($0.id).inserted
    }.sorted { ($0.start ?? .distantFuture) < ($1.start ?? .distantFuture) }
    let now = events.filter {
      guard let start = $0.start, let end = $0.end else { return false }
      return start <= date && end > date
    }
    let upcoming = events.filter { ($0.start ?? .distantPast) > date }
    // Someone else's, free or cancelled events are listed but never become next.
    let first = upcoming.first { $0.canBeNext }
    // Rows follow the next event; with nothing next they are the free time left today.
    let after = first?.start ?? .distantPast
    var rows: [(Date, Row)] = upcoming.filter { $0.id != first?.id }.compactMap { e in
      e.start.map { ($0, .event(e)) }
    }
    for block in freeBlocks where confirmed {
      guard let start = block.start, let end = block.end, end > date, start >= after else { continue }
      let minutes = start > date ? block.minutes : Int(end.timeIntervalSince(date) / 60)
      if minutes > 0 { rows.append((start, .free(until: end, minutes: minutes))) }
    }
    let meal = meals.first { !$0.hasRoom && (parseDate($0.endsAt) ?? .distantPast) > date }
    var flag: Flag? = meal.map { .noMealRoom($0.meal) }
    if flag == nil, let overload, let end = overload.end, end > date {
      flag = .noBreak(minutes: overload.minutes, until: end)
    }
    return Moment(
      now: now, next: first, rows: rows.sorted { $0.0 < $1.0 }.map(\.1),
      flag: confirmed ? flag : nil, hasCompleteAvailability: confirmed)
  }
}
/// "45 min", "2 h", "1 h 30 min".
func durationText(minutes: Int) -> String {
  let h = minutes / 60
  let m = minutes % 60
  if h == 0 { return "\(m) min" }
  return m == 0 ? "\(h) h" : "\(h) h \(m) min"
}
func parseDate(_ raw: String?) -> Date? {
  guard let raw else { return nil }
  let f = ISO8601DateFormatter()
  f.formatOptions = [.withInternetDateTime, .withFractionalSeconds]
  if let result = f.date(from: raw) { return result }
  f.formatOptions = [.withInternetDateTime]
  return f.date(from: raw)
}
/// Records on this Mac keep the hosted service's first name, matching `record_server` in Rust, so
/// card positions and snoozes survive the move to a new address.
func recordIdentity(_ identity: String) -> String {
  let hosted = "https://api.nohmi.xyz|"
  guard identity.hasPrefix(hosted) else { return identity }
  return "https://nohmi-api.coopersully.me|" + identity.dropFirst(hosted.count)
}
func canonicalOrigin(_ raw: String) throws -> String {
  guard let c = URLComponents(string: raw), let scheme = c.scheme?.lowercased(),
    let host = c.host?.lowercased(), c.user == nil, c.password == nil, c.query == nil,
    c.fragment == nil, c.path.isEmpty || c.path == "/",
    scheme == "https"
      || (scheme == "http" && ["localhost", "127.0.0.1", "[::1]", "::1"].contains(host))
  else {
    throw NativeError.message("Server must be an HTTPS origin (HTTP is allowed only on loopback)")
  }
  let normalizedHost = host.contains(":") && !host.hasPrefix("[") ? "[\(host)]" : host
  let port = c.port.flatMap {
    ($0 == 443 && scheme == "https") || ($0 == 80 && scheme == "http") ? nil : $0
  }
  return "\(scheme)://\(normalizedHost)\(port.map { ":\($0)" } ?? "")"
}
private func nativeDigest(_ parts: [String]) -> String {
  SHA256.hash(data: Data(parts.joined(separator: "\u{0}").utf8)).map {
    String(format: "%02x", $0)
  }.joined()
}

func nativeFingerprint(_ value: String) -> String { nativePrefix + nativeDigest([value]) }

/// Uses the record name, so snoozes, receipts and scheduled notifications keep their IDs.
func notificationID(_ parts: String...) -> String {
  nativePrefix + nativeDigest(parts.map(recordIdentity))
}

func canonicalNotificationID(_ identifier: String) -> String {
  let parts = identifier.split(separator: ".", omittingEmptySubsequences: false)
  guard parts.count >= 2, let digest = parts.dropFirst().first, digest.count == 64,
    digest.allSatisfy({ "0123456789abcdef".contains($0) }),
    parts.dropFirst(2).allSatisfy({ $0 == "snooze" })
  else { return identifier }
  return nativePrefix + parts.dropFirst().joined(separator: ".")
}

/// A join link the Calendar widget may open: https only, as the API, iPhone and menu bar require.
func secureJoinURL(_ raw: String?) -> URL? {
  guard let url = validMeetingURL(raw), url.scheme?.lowercased() == "https" else { return nil }
  return url
}
func validMeetingURL(_ raw: String?) -> URL? {
  guard let raw, let u = URL(string: raw),
    ["https", "http"].contains(u.scheme?.lowercased() ?? ""), u.host != nil, u.user == nil,
    u.password == nil
  else { return nil }
  return u
}
enum NativeError: LocalizedError {
  case message(String)
  var errorDescription: String? {
    switch self {
    case .message(let s): return s
    }
  }
}

struct PlannedAlert: Equatable {
  var identifier: String
  var kind: String
  var materialID: String
  var title: String
  var body: String
  var fireAt: Date
  var path: String
  var conferenceURL: String?
}
struct AlertPlanner {
  // A conservative budget leaves room for mail and snoozes in the OS queue.
  static func plan(snapshot s: NativeSnapshot, preferences p: NotificationPreferences, now: Date)
    -> [PlannedAlert]
  {
    guard p.enabled, !s.stale else { return [] }
    var alerts: [PlannedAlert] = []
    var missed: [(String, WorkItem)] = []
    for (kind, items, enabled) in [
      ("task", s.tasks, p.tasks), ("reminder", s.reminders, p.reminders),
    ] where enabled {
      for item in items where item.active {
        guard let due = parseDate(item.dueAt) else { continue }
        if due < now.addingTimeInterval(-60) {
          missed.append((kind, item))
          continue
        }
        let fire = afterQuietHours(
          max(due, now.addingTimeInterval(1)), preferences: p, calendar: s.calendar)
        alerts.append(
          PlannedAlert(
            identifier: notificationID(s.identity, kind, item.id, item.dueAt!), kind: kind,
            materialID: item.id, title: p.preview ? item.title : "\(kind.capitalized) due",
            body: p.preview ? "Due now" : "Open nohmi to view details", fireAt: fire,
            path: kind == "task" ? "/tasks" : "/reminders", conferenceURL: nil))
      }
    }
    if !missed.isEmpty {
      let day = s.calendar.startOfDay(for: now).timeIntervalSince1970.description
      alerts.append(
        PlannedAlert(
          identifier: notificationID(s.identity, "catchup", day), kind: "summary", materialID: "",
          title: "Work to catch up on", body: "\(missed.count) incomplete due items in nohmi",
          fireAt: afterQuietHours(now.addingTimeInterval(2), preferences: p, calendar: s.calendar),
          path: "/today", conferenceURL: nil))
    }
    if p.calendar {
      for event in s.events
      where event.active && !event.allDay
        && (p.calendarIds.isEmpty || p.calendarIds.contains(event.calendarId))
      {
        guard let start = parseDate(event.startsAt), let end = parseDate(event.endsAt), end > now
        else { continue }
        let fire = afterQuietHours(
          max(
            start.addingTimeInterval(-Double(min(max(p.advanceMinutes, 0), 1440)) * 60),
            now.addingTimeInterval(1)), preferences: p, calendar: s.calendar)
        guard fire < end else { continue }
        alerts.append(
          PlannedAlert(
            identifier: notificationID(s.identity, "event", event.id, event.startsAt), kind: "event",
            materialID: event.id, title: p.preview ? event.title : "Upcoming event",
            body: "Open nohmi for event details", fireAt: fire, path: "/calendar",
            conferenceURL: validMeetingURL(event.conferenceUrl)?.absoluteString))
      }
    }
    var seen = Set<String>()
    return Array(
      alerts.sorted { $0.fireAt < $1.fireAt }.filter {
        $0.fireAt < now.addingTimeInterval(7 * 86400) && seen.insert($0.identifier).inserted
      }.prefix(48))
  }
  static func minutes(_ raw: String?) -> Int? {
    guard let raw else { return nil }
    let bits = raw.split(separator: ":")
    guard bits.count == 2, let h = Int(bits[0]), let m = Int(bits[1]), (0...23).contains(h),
      (0...59).contains(m)
    else { return nil }
    return h * 60 + m
  }
  static func afterQuietHours(
    _ date: Date, preferences p: NotificationPreferences, calendar: Calendar
  ) -> Date {
    guard let start = minutes(p.quietStart), let end = minutes(p.quietEnd), start != end else {
      return date
    }
    let c = calendar.dateComponents([.hour, .minute], from: date)
    let current = (c.hour ?? 0) * 60 + (c.minute ?? 0)
    let quiet = start < end ? current >= start && current < end : current >= start || current < end
    guard quiet else { return date }
    return calendar.nextDate(
      after: date, matching: DateComponents(hour: end / 60, minute: end % 60),
      matchingPolicy: .nextTime, repeatedTimePolicy: .first) ?? date
  }
}

enum NotificationEligibility {
  static func isCurrent(
    _ info: [AnyHashable: Any], snapshot s: NativeSnapshot, preferences: NotificationPreferences,
    now: Date
  ) -> Bool {
    guard preferences.enabled, info["serverUrl"] as? String == s.serverUrl,
      info["accountId"] as? String == s.accountId, let kind = info["kind"] as? String
    else { return false }
    let id = info["id"] as? String ?? ""
    let occurrence = info["occurrence"] as? String ?? ""
    switch kind {
    case "task":
      return preferences.tasks
        && s.tasks.contains { $0.id == id && $0.active && $0.dueAt == occurrence }
    case "reminder":
      return preferences.reminders
        && s.reminders.contains { $0.id == id && $0.active && $0.dueAt == occurrence }
    case "event":
      return preferences.calendar
        && s.events.contains {
          $0.id == id && $0.active && $0.startsAt == occurrence
            && (parseDate($0.endsAt) ?? .distantPast) > now
            && (preferences.calendarIds.isEmpty || preferences.calendarIds.contains($0.calendarId))
        }
    case "mail": return preferences.mail && preferences.mailAccountIds.contains(id)
    case "summary":
      return
        (preferences.tasks
        && s.tasks.contains { $0.active && (parseDate($0.dueAt) ?? .distantFuture) < now })
        || (preferences.reminders
          && s.reminders.contains { $0.active && (parseDate($0.dueAt) ?? .distantFuture) < now })
    default: return false
    }
  }
}
