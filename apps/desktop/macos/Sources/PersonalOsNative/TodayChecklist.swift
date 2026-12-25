import Foundation

// The day's tasks and reminders as one checklist, for the iPhone "today" widget. Foundation only,
// so the same file builds into the Mac package (where it is unit tested) and the iPhone widget
// target through the symlink in apps/mobile/targets/widgets/_shared. The ordering and late rule
// match the Mac widget's checklist: items due today in time order, then earlier unfinished items
// as ordinary rows; only a task whose deadline has passed is late.

struct TodayChecklistItem: Codable, Equatable {
  enum Kind: String, Codable { case task, reminder }
  var id: String
  var kind: Kind
  var title: String
  var dueAt: String?
  var scheduledAt: String?
  var revision: Int?
  var updatedAt: String?
}

struct TodayChecklistRow: Equatable, Identifiable {
  let item: TodayChecklistItem
  /// A task whose deadline has passed. Reminders roll over without the label.
  let late: Bool
  /// Due today, so its time is worth showing.
  let dueToday: Bool
  let displayAt: String
  var id: String { "\(item.kind.rawValue):\(item.id)" }
}

/// Open tasks and reminders read at `generatedAt`, kept so a locked or offline widget can still
/// show the day. Holds everything due through the next few days; the rows are computed at render
/// time so the list rolls over at midnight without a fresh read.
struct TodayChecklistSnapshot: Codable, Equatable {
  static let supportedVersion = 1
  var version: Int
  var generatedAt: String
  var items: [TodayChecklistItem]
  // An opaque handle for buttons. Never put a session marker or credentials in an intent.
  var generation = UUID().uuidString
  /// How many of today's items were finished when this was read; nil when that couldn't be counted.
  var finishedToday: Int? = nil

  static func nextMidnight(after date: Date, calendar: Calendar = .current) -> Date? {
    calendar.dateInterval(of: .day, for: date)?.end
  }

  /// How far ahead the snapshot reads, so a deadline coming up can be named.
  static let lookaheadDays = 3

  func rows(now: Date, calendar: Calendar = .current) -> [TodayChecklistRow] {
    let start = calendar.startOfDay(for: now)
    // Normalize to the day's real start: where a clock change skips midnight, adding a day to
    // a 01:00 start would otherwise land an hour into the next day.
    guard let nextDay = calendar.date(byAdding: .day, value: 1, to: start) else { return [] }
    let end = calendar.startOfDay(for: nextDay)
    var seen = Set<String>()
    let rows = items.compactMap { item -> (TodayChecklistRow, Date)? in
      let due = parseDate(item.dueAt)
      let scheduled = item.kind == .task ? parseDate(item.scheduledAt) : nil
      let earlier = due.map { $0 < start } ?? false
      let reserved = !earlier && scheduled.map { $0 >= start && $0 < end } == true
      guard let at = reserved ? scheduled : due, at < end,
        let raw = reserved ? item.scheduledAt : item.dueAt
      else { return nil }
      let row = TodayChecklistRow(
        item: item, late: item.kind == .task && earlier,
        dueToday: at >= start, displayAt: raw)
      guard seen.insert(row.id).inserted else { return nil }
      return (row, at)
    }
    return rows.sorted { a, b in
      if a.0.dueToday != b.0.dueToday { return a.0.dueToday }
      return a.1 != b.1 ? a.1 < b.1 : a.0.id < b.0.id
    }.map { $0.0 }
  }

  /// Items finished today, or nil once the day this was counted on is over.
  func finished(now: Date, calendar: Calendar = .current) -> Int? {
    guard let read = parseDate(generatedAt), calendar.isDate(read, inSameDayAs: now) else {
      return nil
    }
    return finishedToday
  }

  /// The nearest task deadline after today and within the lookahead, if any: the one quiet line
  /// that says something is coming up. Reminders are not deadlines.
  func comingUp(now: Date, calendar: Calendar = .current) -> TodayChecklistItem? {
    let start = calendar.startOfDay(for: now)
    guard let nextDay = calendar.date(byAdding: .day, value: 1, to: start),
      let limitDay = calendar.date(byAdding: .day, value: Self.lookaheadDays + 1, to: start)
    else { return nil }
    let tomorrow = calendar.startOfDay(for: nextDay)
    let limit = calendar.startOfDay(for: limitDay)
    return items.compactMap { item -> (TodayChecklistItem, Date)? in
      guard item.kind == .task, let due = parseDate(item.dueAt), due >= tomorrow, due < limit
      else { return nil }
      return (item, due)
    }
    .min { $0.1 != $1.1 ? $0.1 < $1.1 : $0.0.id < $1.0.id }?.0
  }

  /// The same snapshot without one item, after it was checked off.
  func removing(id: String, kind: TodayChecklistItem.Kind, now: Date = Date())
    -> TodayChecklistSnapshot
  {
    var next = self
    // Only an item on today's list becomes one of today's stones.
    if rows(now: now).contains(where: { $0.item.id == id && $0.item.kind == kind }) {
      next.finishedToday = finished(now: now).map { $0 + 1 }
    }
    next.items.removeAll { $0.id == id && $0.kind == kind }
    return next
  }
}

enum TodayChecklistText {
  /// "3 left", or nil when the list is clear.
  static func left(_ count: Int) -> String? { count > 0 ? "\(count) left" : nil }
  /// "9:30 am", lowercase, in the device's time format.
  static func time(_ raw: String?, timeZone: TimeZone = .current, locale: Locale = .current)
    -> String?
  {
    guard let at = parseDate(raw) else { return nil }
    let f = DateFormatter()
    f.locale = locale
    f.timeZone = timeZone
    f.dateStyle = .none
    f.timeStyle = .short
    return f.string(from: at).lowercased()
  }
  /// "renew passport · thu", the quiet line for a deadline coming up.
  static func comingUp(_ item: TodayChecklistItem, timeZone: TimeZone = .current) -> String? {
    guard let at = parseDate(item.dueAt) else { return nil }
    let f = DateFormatter()
    f.timeZone = timeZone
    f.locale = Locale(identifier: "en_US_POSIX")
    f.dateFormat = "EEE"
    return "next: \(item.title) · \(f.string(from: at).lowercased())"
  }
}

/// The in-app route for one item: the task editor, which reads tasks and reminders alike.
func todayChecklistItemURL(_ item: TodayChecklistItem) -> URL {
  var c = URLComponents()
  c.scheme = "personal-os"
  c.host = "task-editor"
  c.queryItems = [
    URLQueryItem(name: "id", value: item.id), URLQueryItem(name: "kind", value: item.kind.rawValue),
  ]
  return c.url ?? URL(string: "personal-os://today")!
}
let todayChecklistTodayURL = URL(string: "personal-os://today")!

/// The last snapshot a widget read, kept in the App Group and scoped to one signed-in identity so
/// a sign-out or account change never shows it.
struct TodayChecklistCache {
  let container: URL
  var url: URL { container.appendingPathComponent("personal-os-today-checklist-v1.json") }
  private struct Entry: Codable {
    var identity: String
    var snapshot: TodayChecklistSnapshot
  }
  func read(identity: String) -> TodayChecklistSnapshot? {
    guard let data = try? Data(contentsOf: url), data.count <= 512 * 1024,
      let entry = try? JSONDecoder().decode(Entry.self, from: data), entry.identity == identity,
      entry.snapshot.version == TodayChecklistSnapshot.supportedVersion
    else { return nil }
    return entry.snapshot
  }
  func write(_ snapshot: TodayChecklistSnapshot, identity: String) throws {
    let data = try JSONEncoder().encode(Entry(identity: identity, snapshot: snapshot))
    guard data.count <= 512 * 1024 else { throw CocoaError(.fileWriteOutOfSpace) }
    try data.write(
      to: url, options: [.atomic, .completeFileProtectionUntilFirstUserAuthentication])
  }
  func clear() { try? FileManager.default.removeItem(at: url) }
}
