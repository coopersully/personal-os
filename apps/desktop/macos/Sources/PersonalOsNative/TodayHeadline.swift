import Foundation

// Today's title on a widget: what kind of day it is, never a count of needs or when something was
// last checked. It mirrors `todayHeadline` (packages/domain/src/today-headline.ts); keep the two in
// step. Foundation only, so the Mac package tests what both widget bundles show.

struct TodayHeadline: Equatable {
  /// Which sky the widget draws.
  enum Sky: Equatable { case dawn, day, night, unknown }
  var title: String
  var detail: String?
  var sky: Sky

  private static let shortTitle = 32
  private static let numbers = [
    "No", "One", "Two", "Three", "Four", "Five", "Six", "Seven", "Eight", "Nine",
  ]
  private static func word(_ count: Int) -> String {
    numbers.indices.contains(count) ? numbers[count] : "\(count)"
  }
  private static func capital(_ words: String) -> String {
    words.prefix(1).uppercased() + words.dropFirst()
  }

  /// "10:30": the widget is about today, so the hour alone is clear.
  static func clock(_ raw: String?, timeZone: String) -> String? {
    parseDate(raw).map { clock($0, timeZone: timeZone) }
  }
  static func clock(_ at: Date, timeZone: String) -> String {
    let f = DateFormatter()
    f.locale = Locale(identifier: "en_US_POSIX")
    f.timeZone = TimeZone(identifier: timeZone) ?? .current
    f.dateFormat = "h:mm"
    return f.string(from: at)
  }

  /// Hours into the person's own day, 0 to 24.
  static func hour(_ at: Date, timeZone: String) -> Double {
    var calendar = Calendar(identifier: .gregorian)
    calendar.timeZone = TimeZone(identifier: timeZone) ?? .current
    let c = calendar.dateComponents([.hour, .minute], from: at)
    return Double(c.hour ?? 0) + Double(c.minute ?? 0) / 60
  }
  static func sky(_ hour: Double) -> Sky {
    hour < 5 || hour >= 19.5 ? .night : hour < 11 ? .dawn : .day
  }

  /// `verdict` is the one this widget may show now. The words can name people, events and tasks, so
  /// a locked iPhone without the opt-in shows the plain verdict instead.
  static func make(_ glance: TodayGlance, verdict: TodayGlanceVerdict, now: Date) -> TodayHeadline {
    let zone = glance.timeZone
    let at = hour(now, timeZone: zone)
    if verdict.kind.isSetupState {
      return TodayHeadline(
        title: TodayGlanceText.verdictLine(verdict, timeZone: zone, now: now), detail: nil,
        sky: .unknown)
    }
    if verdict.kind == .stale || verdict.kind == .unknown {
      let lagging = glance.laggingSources.map { TodayGlanceText.workspaceName($0.workspace) }
      if let first = lagging.first, glance.isRecent(at: now) {
        // The rest of the day is known, so only the workspace that fell behind is named.
        return TodayHeadline(
          title: words(glance, now: now) ?? "Nothing needs you so far",
          detail: lagging.count == 1
            ? "\(first) isn\u{2019}t checked yet" : "Some workspaces aren\u{2019}t checked yet",
          sky: sky(at))
      }
      return TodayHeadline(
        title: "Your day may have changed",
        detail: parseDate(verdict.lastCheckedAt) == nil
          ? "Open nohmi to check"
          : TodayGlanceText.verdictLine(verdict, timeZone: zone, now: now),
        sky: .unknown)
    }
    if let day = glance.day {
      return TodayHeadline(title: day.sentence, detail: nil, sky: sky(at))
    }
    if let title = words(glance, now: now) {
      return TodayHeadline(title: title, detail: nil, sky: sky(at))
    }
    let title: String
    if verdict.count > 0 {
      title = "A few things are waiting"
    } else if at >= 18 {
      title = "That\u{2019}s the day. Nothing left tonight."
    } else if glance.eventsLeft == 0 {
      title = "Nothing on your calendar, and nothing needs you"
    } else {
      title = "Nothing needs you today"
    }
    return TodayHeadline(title: title, detail: nil, sky: sky(at))
  }

  private static func words(_ glance: TodayGlance, now: Date) -> String? {
    let said = [calendar(glance, now: now), need(glance)].compactMap { $0 }
    return said.isEmpty ? nil : said.joined(separator: " ")
  }

  private static func calendar(_ glance: TodayGlance, now: Date) -> String? {
    guard let event = glance.nextEvent, let start = parseDate(event.startsAt), start > now else {
      return nil
    }
    let at = clock(start, timeZone: glance.timeZone)
    let name = event.title.trimmingCharacters(in: .whitespacesAndNewlines)
    let title = capital(name.isEmpty ? "an untitled event" : name)
    let named = title.count <= shortTitle
    guard let left = glance.eventsLeft else {
      return named ? "\(title) at \(at)." : "Next up at \(at)."
    }
    if left <= 1 {
      return named
        ? "\(title) at \(at), then you\u{2019}re free." : "One thing left today, at \(at)."
    }
    return named
      ? "\(title) at \(at), then \(word(left - 1).lowercased()) more."
      : "\(word(left)) things left today, starting at \(at)."
  }

  /// The one need worth naming: who is waiting first, then what is due, then what to decide.
  private static func need(_ glance: TodayGlance) -> String? {
    let rows = glance.needsYou.filter { $0.kind != "decision" }
    let mail = rows.filter { $0.kind == "mail_thread" }
    func beyond(_ workspace: String) -> Int {
      glance.more?.first { $0.workspace == workspace }?.count ?? 0
    }
    if !mail.isEmpty {
      var people: [String] = []
      for person in mail.compactMap(\.person) where !people.contains(person) {
        people.append(person)
      }
      let count = mail.count + beyond("mail")
      if people.isEmpty || people.count > 2 || count > mail.count {
        return count == 1 ? "One email needs a reply." : "\(word(count)) emails need a reply."
      }
      return people.count == 1
        ? "\(people[0]) is waiting on you."
        : "\(people[0]) and \(people[1]) are waiting on you."
    }
    let tasks = rows.filter { $0.workspace == "tasks" }
    let due = tasks.count + beyond("tasks")
    if due == 1, !tasks.isEmpty {
      return tasks[0].title.count <= shortTitle
        ? "\u{201C}\(tasks[0].title)\u{201D} is due." : "One task is due."
    }
    if due > 0 { return "\(word(due)) tasks are due." }
    let decisions = glance.needsYou.filter { $0.kind == "decision" }.count
    if decisions == 1 { return "One quick decision is waiting." }
    if decisions > 1 { return "\(word(decisions)) quick decisions are waiting." }
    return rows.first.map { "\($0.title)." }
  }
}

extension TodayGlance {
  /// Read within the last fifteen minutes, whatever its verdict.
  func isRecent(at now: Date) -> Bool { expiresAt.map { now < $0 } ?? false }
}
