import Foundation

// Calendar's today answer for the iPhone widgets and Siri, built into both the app and the widget
// extension (`_shared`). It decodes `GET /v1/calendars/today?privacy=redacted`, so a private event
// is already "Busy". Next, free time and the day checks are the API's; `at(_:)` only picks what is
// current at a timeline entry's date. `CalendarNow` and `at(_:)` mirror the Mac widget's copy in
// apps/desktop/macos/Sources/PersonalOsNative/Models.swift (#507), which lives inside the Mac
// snapshot file and so cannot be shared by symlink; keep the two in step.

struct CalendarNow: Codable, Equatable {
  struct Event: Codable, Equatable, Identifiable {
    var id: String
    var title: String
    var startsAt: String
    var endsAt: String
    var joinUrl: String? = nil
    /// The API's mark for an event that can be the next commitment (busy, own calendar, not
    /// cancelled); absent in answers cached before it existed.
    var countsAsNext: Bool? = nil
    var canBeNext: Bool { countsAsNext ?? true }
    var start: Date? { parseDate(startsAt) }
    var end: Date? { parseDate(endsAt) }
  }
  struct Coverage: Codable, Equatable {
    var complete: Bool
    var reasons: [String]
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
    /// The running event a headline or Siri names: the person's own, never someone else's.
    var current: Event? { now.last { $0.canBeNext } }
    /// Free blocks only, for the Lock Screen's second line.
    var free: [(until: Date, minutes: Int)] {
      rows.compactMap {
        if case .free(let until, let minutes) = $0 { return (until, minutes) }
        return nil
      }
    }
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
  // Older responses and widget caches have no coverage.
  var coverage: Coverage? = nil

  /// A delayed refresh can leave the same answer on screen past either cutoff.
  func isStale(at instant: Date) -> Bool {
    guard let checked = parseDate(generatedAt), TimeZone(identifier: timeZone) != nil else {
      return true
    }
    return instant.timeIntervalSince(checked) >= 900
      || CalendarTodayLoader.localDate(timeZone, now: checked) != date
      || CalendarTodayLoader.localDate(timeZone, now: instant) != date
  }

  func hasCompleteAvailability(at instant: Date) -> Bool {
    coverage?.complete == true && !isStale(at: instant)
  }

  /// Siri includes the gap before the next event, unlike the widget's timeline rows.
  func remainingFree(at now: Date) -> [(start: Date, end: Date)] {
    guard hasCompleteAvailability(at: now) else { return [] }
    return freeBlocks.compactMap { block in
      guard let start = block.start, let end = block.end, end > now else { return nil }
      return (max(start, now), end)
    }
  }

  /// Event starts and ends, free block edges and check deadlines still ahead of `now`.
  func boundaries(after now: Date) -> [Date] {
    let events = happeningNow + (next.map { [$0] } ?? []) + later
    let dates =
      events.flatMap { [$0.start, $0.end] } + freeBlocks.flatMap { [$0.start, $0.end] }
      + meals.map { parseDate($0.endsAt) } + [overload?.end]
    return Array(Set(dates.compactMap { $0 }.filter { $0 > now })).sorted()
  }

  /// Reserve expiry and planning midnight even if countdowns and events fill the timeline.
  func widgetDates(from now: Date) -> [Date] {
    var calendar = Calendar(identifier: .gregorian)
    calendar.timeZone = TimeZone(identifier: timeZone) ?? .current
    let midnight = calendar.dateInterval(of: .day, for: now)?.end ?? now.addingTimeInterval(86400)
    var dates: Set<Date> = [now, midnight]
    if let expiry = parseDate(generatedAt)?.addingTimeInterval(900), expiry > now, expiry < midnight
    {
      dates.insert(expiry)
    }
    var candidates = boundaries(after: now)
    if let start = at(now).next?.start {
      let minutes = min(60, Int(start.timeIntervalSince(now) / 60))
      candidates += (1...max(1, minutes)).map { now.addingTimeInterval(Double($0) * 60) }
        .filter { $0 < start }
    }
    for boundary in candidates.sorted() {
      guard dates.count < 120, boundary < midnight else { break }
      dates.insert(boundary)
    }
    return dates.sorted()
  }

  func at(_ date: Date) -> Moment {
    let confirmed = hasCompleteAvailability(at: date)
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
      guard let start = block.start, let end = block.end, end > date, start >= after else {
        continue
      }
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

  /// Every title replaced by "Busy", for Lock Screen widgets when titles are hidden.
  var busyTitles: CalendarNow {
    var copy = self
    func busy(_ e: Event) -> Event {
      var x = e
      x.title = "Busy"
      return x
    }
    copy.next = next.map(busy)
    copy.happeningNow = happeningNow.map(busy)
    copy.later = later.map(busy)
    return copy
  }

  /// Decodes the API's `{ "today": … }` envelope.
  static func decode(_ data: Data) throws -> CalendarNow {
    try JSONDecoder().decode(Envelope.self, from: data).today.calendarNow
  }
  private struct Envelope: Decodable { var today: Answer }
  private struct Occurrence: Decodable {
    struct EventFields: Decodable {
      var id: String
      var title: String
    }
    var event: EventFields
    var startsAt: String
    var endsAt: String
    var countsAsNext: Bool?
    func asEvent(joinUrl: String? = nil) -> Event {
      Event(
        id: "\(event.id)|\(startsAt)", title: String(event.title.prefix(240)), startsAt: startsAt,
        endsAt: endsAt, joinUrl: joinUrl, countsAsNext: countsAsNext)
    }
  }
  private struct Answer: Decodable {
    struct Next: Decodable {
      var occurrence: Occurrence
      var joinUrl: String?
    }
    struct FreeTime: Decodable {
      var blocks: [Span]
      var coverage: Coverage?
    }
    struct Checks: Decodable {
      struct MealCheck: Decodable {
        struct Window: Decodable { var endsAt: String }
        var meal: String
        var window: Window
        var hasRoom: Bool
      }
      var meals: [MealCheck]
      var overload: Span?
    }
    var generatedAt: String
    var timeZone: String
    var date: String
    var next: Next?
    var happeningNow: [Occurrence]
    var later: [Occurrence]
    var freeTime: FreeTime
    var checks: Checks
    var nothingLeft: Bool
    var calendarNow: CalendarNow {
      CalendarNow(
        generatedAt: generatedAt, timeZone: timeZone, date: date,
        next: next.map { $0.occurrence.asEvent(joinUrl: $0.joinUrl) },
        happeningNow: happeningNow.prefix(50).map { $0.asEvent() },
        later: later.prefix(50).map { $0.asEvent() }, freeBlocks: Array(freeTime.blocks.prefix(50)),
        meals: checks.meals.map {
          Meal(meal: $0.meal, endsAt: $0.window.endsAt, hasRoom: $0.hasRoom)
        },
        overload: checks.overload, nothingLeft: nothingLeft, coverage: freeTime.coverage)
    }
  }
}

/// "45 min", "2 h", "1 h 30 min".
func calendarDurationText(minutes: Int) -> String {
  let h = minutes / 60
  let m = minutes % 60
  if h == 0 { return "\(m) min" }
  return m == 0 ? "\(h) h" : "\(h) h \(m) min"
}

/// An https meeting link with a host and no credentials, or nil.
func calendarJoinURL(_ raw: String?) -> URL? {
  guard let raw, let url = URL(string: raw), url.scheme?.lowercased() == "https", url.host != nil,
    url.user == nil, url.password == nil
  else { return nil }
  return url
}

let calendarURL = URL(string: "personal-os://calendar")!

/// Device-only Calendar widget settings the app writes to the App Group
/// (src/features/widgets/calendar-widget-settings.ios.tsx); keep the key in step.
enum CalendarWidgetSettings {
  static let hideLockScreenTitlesKey = "calendarHideLockScreenTitles"
  static var hideLockScreenTitles: Bool {
    MailWidgetSession.appGroup.flatMap { UserDefaults(suiteName: $0) }?
      .integer(forKey: hideLockScreenTitlesKey) == 1
  }
}

struct CalendarTodayCache {
  let container: URL
  var url: URL { container.appendingPathComponent("personal-os-calendar-today-v1.json") }
  private struct Entry: Codable {
    var identity: String
    var today: CalendarNow
  }
  func read(identity: String) -> CalendarNow? {
    guard let data = try? Data(contentsOf: url), data.count <= 512 * 1024,
      let entry = try? JSONDecoder().decode(Entry.self, from: data), entry.identity == identity
    else { return nil }
    return entry.today
  }
  func write(_ today: CalendarNow, identity: String) throws {
    let data = try JSONEncoder().encode(Entry(identity: identity, today: today))
    try data.write(
      to: url, options: [.atomic, .completeFileProtectionUntilFirstUserAuthentication])
  }
  func clear() { try? FileManager.default.removeItem(at: url) }
}

/// Reads Calendar's today answer for widgets and Siri, falling back to the last answer this person
/// read when the request fails or the iPhone is locked. The same shape as `MailGlanceLoader`.
enum CalendarTodayLoader {
  enum Failure: Error {
    case signedOut
    /// Locked with nothing cached yet.
    case locked
    case unavailable(String)
  }
  struct Result {
    var today: CalendarNow
    /// True when this is a cached answer because a fresh one could not be read.
    var stale: Bool
    /// True when the iPhone was locked, so the answer may be spoken or shown on a locked screen.
    var locked: Bool

    init(today: CalendarNow, stale: Bool, locked: Bool = false) {
      self.today = today
      self.stale = stale
      self.locked = locked
      // Retain cached events, but a failed refresh invalidates the old free-time evidence.
      if stale { self.today.coverage = .init(complete: false, reasons: ["stale"]) }
    }

    /// The answer as a locked screen may show it: every title "Busy" when this iPhone hides
    /// titles on the Lock Screen.
    var forDisplay: CalendarNow {
      locked && CalendarWidgetSettings.hideLockScreenTitles ? today.busyTitles : today
    }
  }

  static var cache: CalendarTodayCache? {
    MailWidgetSession.appGroup
      .flatMap { FileManager.default.containerURL(forSecurityApplicationGroupIdentifier: $0) }
      .map(CalendarTodayCache.init)
  }

  static func load() async throws -> Result {
    guard let identity = MailWidgetSession.identity else {
      cache?.clear()
      throw Failure.signedOut
    }
    // A cached answer from an earlier day says nothing about today.
    let cached = cache?.read(identity: identity).flatMap {
      $0.date == localDate($0.timeZone) ? $0 : nil
    }
    let credentials: MailWidgetSession.Credentials
    switch MailWidgetSession.read() {
    case .signedIn(let value): credentials = value
    case .signedOut: throw Failure.signedOut
    case .locked:
      if let cached { return Result(today: cached, stale: true, locked: true) }
      throw Failure.locked
    case .unavailable:
      if let cached { return Result(today: cached, stale: true) }
      throw Failure.unavailable("Open nohmi to finish setting up widgets.")
    }
    do {
      let today = try await fetch(credentials)
      guard MailWidgetSession.identity == identity else { throw Failure.signedOut }
      try? cache?.write(today, identity: identity)
      return Result(today: today, stale: false)
    } catch Failure.signedOut {
      throw Failure.signedOut
    } catch {
      if let cached { return Result(today: cached, stale: true) }
      throw Failure.unavailable(error.localizedDescription)
    }
  }

  static func localDate(_ timeZone: String, now: Date = Date()) -> String {
    var calendar = Calendar(identifier: .gregorian)
    calendar.timeZone = TimeZone(identifier: timeZone) ?? .current
    let c = calendar.dateComponents([.year, .month, .day], from: now)
    return String(format: "%04d-%02d-%02d", c.year ?? 0, c.month ?? 0, c.day ?? 0)
  }

  private static func fetch(_ credentials: MailWidgetSession.Credentials) async throws
    -> CalendarNow
  {
    guard let url = URL(string: credentials.origin + "/v1/calendars/today?privacy=redacted") else {
      throw NativeError.message("Invalid nohmi server")
    }
    var request = URLRequest(url: url)
    request.timeoutInterval = 15
    request.setValue("Session \(credentials.token)", forHTTPHeaderField: "Authorization")
    request.setValue("application/json", forHTTPHeaderField: "Accept")
    let configuration = URLSessionConfiguration.ephemeral
    configuration.httpCookieStorage = nil
    configuration.urlCache = nil
    configuration.timeoutIntervalForResource = 20
    let session = URLSession(
      configuration: configuration, delegate: CalendarRefuseRedirects(), delegateQueue: nil)
    defer { session.invalidateAndCancel() }
    let (data, response) = try await session.data(for: request)
    guard let response = response as? HTTPURLResponse else {
      throw NativeError.message("nohmi did not respond")
    }
    if response.statusCode == 401 { throw Failure.signedOut }
    guard (200..<300).contains(response.statusCode), data.count <= 1024 * 1024 else {
      throw NativeError.message("nohmi could not read Calendar (\(response.statusCode))")
    }
    return try CalendarNow.decode(data)
  }
}

/// The session's Authorization header never follows a redirect to another origin.
private final class CalendarRefuseRedirects: NSObject, URLSessionTaskDelegate {
  func urlSession(
    _ session: URLSession, task: URLSessionTask,
    willPerformHTTPRedirection response: HTTPURLResponse, newRequest request: URLRequest,
    completionHandler: @escaping (URLRequest?) -> Void
  ) { completionHandler(nil) }
}

/// Siri's spoken answers, from the same today answer the widgets show.
enum CalendarSpoken {
  static func time(_ date: Date) -> String { date.formatted(date: .omitted, time: .shortened) }

  static func whatsNext(_ today: CalendarNow, now: Date) -> String {
    let m = today.at(now)
    guard let next = m.next, let start = next.start else {
      if let current = m.current, let end = current.end {
        return "\(current.title) until \(time(end))."
      }
      return m.hasCompleteAvailability
        ? "No upcoming commitments on shown calendars."
        : "No upcoming commitments shown. Free time is unconfirmed."
    }
    let minutes = max(1, Int((start.timeIntervalSince(now) / 60).rounded(.up)))
    let when =
      minutes < 60 ? "in \(calendarDurationText(minutes: minutes))" : "at \(time(start))"
    return "\(next.title) \(when)."
  }

  static func whenFree(_ today: CalendarNow, now: Date) -> String {
    guard today.hasCompleteAvailability(at: now) else { return "Free time is unconfirmed." }
    let blocks = today.remainingFree(at: now)
    guard !blocks.isEmpty else { return "No free blocks left in today’s work hours." }
    let parts = blocks.prefix(3).map { block -> String in
      let minutes = Int(block.end.timeIntervalSince(block.start) / 60)
      let from = block.start <= now ? "now" : time(block.start)
      return "\(from) to \(time(block.end)), \(calendarDurationText(minutes: minutes))"
    }
    return "Free " + parts.joined(separator: "; ") + "."
  }

  static func failure(_ error: Error) -> String {
    switch error {
    case CalendarTodayLoader.Failure.signedOut: return "Open nohmi and sign in to check Calendar."
    case CalendarTodayLoader.Failure.locked:
      return "Unlock your iPhone so nohmi can check Calendar."
    default: return "nohmi couldn't check Calendar right now."
    }
  }
}
