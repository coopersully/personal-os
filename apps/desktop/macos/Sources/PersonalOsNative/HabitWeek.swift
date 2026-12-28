import Foundation

// This week's habits as the widgets read them (`GET /v1/habits`), and what the Habits widget says.
// Foundation only. A habit marked private never leaves this file, and a paused one asks nothing.

struct HabitWeek: Codable, Equatable {
  struct Day: Codable, Equatable {
    var date: String
    /// "logged", "open" or "upcoming". Open never means the person missed it.
    var state: String
  }
  struct Week: Codable, Equatable {
    var timeZone: String
    var completed: Int
    var days: [Day]
  }
  struct Habit: Codable, Equatable, Identifiable {
    var id: String
    var name: String
    var kind: String
    var daysPerWeek: Int
    var week: Week
    /// One tap says it all. The other kinds need an amount, so they open in nohmi.
    var isCheckOff: Bool { kind == "yes_no" }
    func isLogged(on date: String) -> Bool {
      week.days.contains { $0.date == date && $0.state == "logged" }
    }
    var progress: String { "\(week.completed) of \(daysPerWeek) this week" }
  }
  var habits: [Habit]

  static func decode(_ data: Data) throws -> HabitWeek {
    struct Answer: Decodable {
      struct Flags: Decodable {
        var sensitive: Bool
        var paused: Bool
        var archived: Bool
      }
      var habits: [Row]
      struct Row: Decodable {
        var habit: Habit
        var flags: Flags
        init(from decoder: Decoder) throws {
          habit = try Habit(from: decoder)
          flags = try Flags(from: decoder)
        }
      }
    }
    return HabitWeek(
      habits: try JSONDecoder().decode(Answer.self, from: data).habits.compactMap { row in
        guard !row.flags.sensitive, !row.flags.paused, !row.flags.archived else { return nil }
        var habit = row.habit
        habit.name = String(habit.name.prefix(120))
        return habit
      })
  }

  /// The habits' own day, or nil when their week has ended since they were read.
  func today(_ now: Date) -> String? {
    guard let week = habits.first?.week else { return nil }
    let f = DateFormatter()
    f.locale = Locale(identifier: "en_US_POSIX")
    f.timeZone = TimeZone(identifier: week.timeZone) ?? .current
    f.dateFormat = "yyyy-MM-dd"
    let date = f.string(from: now)
    return week.days.contains { $0.date == date } ? date : nil
  }
  var midnightZone: TimeZone {
    habits.first.flatMap { TimeZone(identifier: $0.week.timeZone) } ?? .current
  }
}

struct HabitsStory {
  let week: HabitWeek
  let now: Date
  var stale = false

  private var today: String? { week.today(now) }
  /// Still worth doing today: not logged yet, and short of its own number of days.
  var left: [HabitWeek.Habit] {
    guard let today else { return [] }
    return week.habits.filter { !$0.isLogged(on: today) && $0.week.completed < $0.daysPerWeek }
  }
  /// What is left comes first, then what is done.
  var rows: [(habit: HabitWeek.Habit, isDone: Bool)] {
    let open = left
    return open.map { ($0, false) }
      + week.habits.filter { habit in !open.contains { $0.id == habit.id } }.map { ($0, true) }
  }
  /// One stone for each day, solid by the share of habits done that day.
  var stones: [WidgetArt.DayStone] {
    guard let first = week.habits.first, let today else { return [] }
    let letters = ["S", "M", "T", "W", "T", "F", "S"]
    var calendar = Calendar(identifier: .gregorian)
    calendar.timeZone = TimeZone(identifier: "UTC") ?? .current
    return first.week.days.map { day in
      let done = week.habits.filter { $0.isLogged(on: day.date) }.count
      let weekday = parseDate("\(day.date)T12:00:00Z").map { calendar.component(.weekday, from: $0) }
      return WidgetArt.DayStone(
        letter: weekday.map { letters[$0 - 1] } ?? "",
        share: Double(done) / Double(week.habits.count), isToday: day.date == today,
        isAhead: day.date > today)
    }
  }

  /// "Two habits left today". Counts only, so it may show on a locked iPhone.
  var count: String {
    let open = left.count
    if open == 0 { return "Habits are done for today" }
    let words = ["One", "Two", "Three", "Four", "Five", "Six", "Seven", "Eight", "Nine"]
    let said = open <= words.count ? words[open - 1] : "\(open)"
    return "\(said) \(open == 1 ? "habit" : "habits") left today"
  }
  private var spoken: String {
    stones.isEmpty
      ? "" : "\(stones.filter { $0.share > 0 && !$0.isAhead }.count) days with a habit this week"
  }

  func story(hidden: Bool = false) -> WidgetStory {
    if week.habits.isEmpty {
      return WidgetStory(
        title: "No habits yet", detail: "Start one in Tasks and your week shows here.",
        note: stale ? "May be outdated" : nil, sky: stale ? .fog : .tasks)
    }
    guard today != nil else { return .message("A new week has started", "Open nohmi to see it.") }
    let open = left
    var story = WidgetStory(title: count, sky: stale ? .fog : .tasks, detailLines: 1)
    if stale {
      // An old answer can't say today is done.
      if open.isEmpty { story.title = "Habits when last checked" }
      story.note = "May be outdated"
    } else if let next = open.first, !hidden {
      story.detail = open.count == 1 ? next.name : "\(next.name) first"
      story.detailIsPrivate = true
    }
    story.spoken = spoken
    let stones = stones
    story.art = { canvas, _ in WidgetArt.week(stones, canvas) }
    return story
  }
}
