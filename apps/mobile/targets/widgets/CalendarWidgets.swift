import SwiftUI
import WidgetKit

// Calendar on the iPhone: "next" is the one event, and "now" all that is left of the day, each in
// every size. Both read Calendar's redacted today answer, so private events are "Busy";
// with "Hide titles on the Lock Screen" on, a locked iPhone shows every event as Busy. What they say
// and draw is decided in CalendarStory (WidgetStory.swift), shared with the Mac. No agent content.

struct CalendarEntry: TimelineEntry {
  enum State {
    case ready(CalendarNow, stale: Bool)
    case signedOut
    case locked
    case unavailable
  }
  let date: Date
  let state: State
  var hideLockScreenTitles = false
}

struct CalendarProvider: TimelineProvider {
  func placeholder(in context: Context) -> CalendarEntry {
    CalendarEntry(date: Date(), state: .ready(.sample, stale: false))
  }
  func getSnapshot(in context: Context, completion: @escaping (CalendarEntry) -> Void) {
    if context.isPreview { return completion(placeholder(in: context)) }
    Task { completion(await entries(now: Date()).first!) }
  }
  func getTimeline(in context: Context, completion: @escaping (Timeline<CalendarEntry>) -> Void) {
    Task {
      let now = Date()
      completion(
        Timeline(entries: await entries(now: now), policy: .after(now.addingTimeInterval(15 * 60))))
    }
  }
  /// One entry per event, free-block and check boundary left today, plus one a minute until the
  /// next event so "in 42 min" stays right.
  private func entries(now: Date) async -> [CalendarEntry] {
    let state: CalendarEntry.State
    do {
      let result = try await CalendarTodayLoader.load()
      state = .ready(result.today, stale: result.stale)
    } catch CalendarTodayLoader.Failure.signedOut {
      state = .signedOut
    } catch CalendarTodayLoader.Failure.locked {
      state = .locked
    } catch {
      state = .unavailable
    }
    let hide = CalendarWidgetSettings.hideLockScreenTitles
    guard case .ready(let today, let stale) = state else {
      return [CalendarEntry(date: now, state: state, hideLockScreenTitles: hide)]
    }
    return today.widgetDates(from: now).map { date in
      CalendarEntry(
        date: date, state: .ready(today, stale: stale || today.isStale(at: date)),
        hideLockScreenTitles: hide)
    }
  }
}

private func time(_ date: Date?) -> String {
  date?.formatted(date: .omitted, time: .shortened) ?? ""
}

/// Messages for every state but a ready answer.
func calendarMessage(_ state: CalendarEntry.State) -> String? {
  switch state {
  case .ready: return nil
  case .signedOut: return "Sign in to see your day"
  case .locked: return "Unlock to see your calendar"
  case .unavailable: return "nohmi can\u{2019}t read your calendar"
  }
}

private func story(_ today: CalendarNow, stale: Bool, now: Date) -> CalendarStory {
  CalendarStory(today: today, moment: today.at(now), now: now, stale: stale)
}

struct CalendarHomeView: View {
  let entry: CalendarEntry
  let kind: CalendarWidgetKind
  let family: WidgetFamily
  @Environment(\.redactionReasons) private var redaction
  var body: some View {
    if case .ready(let read, let stale) = entry.state {
      let hidden = redaction.contains(.privacy) && entry.hideLockScreenTitles
      let today = hidden ? read.busyTitles : read
      let moment = today.at(entry.date)
      let joined = moment.next ?? moment.current
      CalendarPicture(
        calendar: story(today, stale: stale, now: entry.date), kind: kind, family: family,
        join: calendarJoinURL(joined?.joinUrl).map { (joined?.id ?? "", $0) }, url: calendarURL)
    } else {
      WidgetPicture(story: .message(calendarMessage(entry.state) ?? "", nil), family: family)
    }
  }
}

/// Lock Screen answers, with every title "Busy" when the person hides titles, and whether the
/// answer is a cached one that may be outdated.
private func lockScreenToday(_ entry: CalendarEntry) -> (today: CalendarNow, stale: Bool)? {
  guard case .ready(let today, let stale) = entry.state else { return nil }
  return (entry.hideLockScreenTitles ? today.busyTitles : today, stale)
}

/// One line above the clock: "standup in 12 min".
struct CalendarInlineView: View {
  let entry: CalendarEntry
  var body: some View {
    // One line has no room for "may be outdated"; the rectangular widget and Home Screen say it.
    if let today = lockScreenToday(entry)?.today {
      let m = today.at(entry.date)
      if let next = m.next, let start = next.start {
        let minutes = max(1, Int((start.timeIntervalSince(entry.date) / 60).rounded(.up)))
        Text(
          minutes < 60
            ? "\(next.title) in \(minutes) min" : "\(next.title) at \(time(start))"
        ).privacySensitive()
      } else if let running = m.current {
        Text("\(running.title) until \(time(running.end))").privacySensitive()
      } else {
        Text(m.noNextLabel)
      }
    } else {
      Text(calendarMessage(entry.state) ?? "")
    }
  }
}

/// The next event and when, over the hours that are left.
struct CalendarRectangularView: View {
  let entry: CalendarEntry
  @Environment(\.redactionReasons) private var redaction
  var body: some View {
    if let (read, stale) = lockScreenToday(entry) {
      let hidden = redaction.contains(.privacy)
      let calendar = story(hidden ? read.busyTitles : read, stale: stale, now: entry.date)
      let said = calendar.story(medium: false)
      let hour = TodayHeadline.hour(entry.date, timeZone: read.timeZone)
      let from = min(14, hour.rounded(.down))
      WidgetLockRectangle(
        title: said.title, detail: said.detail, note: said.note,
        marks: WidgetArt.Lock.day(from: from, to: from + 10, now: hour, bars: calendar.bars),
        isPrivate: !hidden && !entry.hideLockScreenTitles)
    } else {
      WidgetLockRectangle(title: "Calendar", detail: calendarMessage(entry.state))
    }
  }
}

struct CalendarNextView: View {
  let entry: CalendarEntry
  @Environment(\.widgetFamily) private var family
  var body: some View {
    Group {
      switch family {
      case .accessoryInline: CalendarInlineView(entry: entry)
      case .accessoryRectangular: CalendarRectangularView(entry: entry)
      case .accessoryCircular: CalendarNextCircle(entry: entry)
      default: CalendarHomeView(entry: entry, kind: .next, family: family)
      }
    }
    .widgetURL(calendarURL)
  }
}

struct CalendarNextWidget: Widget {
  let kind = "app.personal-os.mobile.calendar-next"
  var body: some WidgetConfiguration {
    StaticConfiguration(kind: kind, provider: CalendarProvider()) { CalendarNextView(entry: $0) }
      .configurationDisplayName("Calendar next")
      .description("Your next event, on a picture of the hours ahead.")
      .supportedFamilies(.everySize)
      .contentMarginsDisabled()
  }
}

struct CalendarNowView: View {
  let entry: CalendarEntry
  @Environment(\.widgetFamily) private var family
  var body: some View {
    Group {
      if family.isOnLockScreen {
        CalendarNowLock(entry: entry, family: family)
      } else {
        CalendarHomeView(entry: entry, kind: .now, family: family)
      }
    }
    .widgetURL(calendarURL)
  }
}

struct CalendarNowWidget: Widget {
  let kind = "app.personal-os.mobile.calendar-now"
  var body: some WidgetConfiguration {
    StaticConfiguration(kind: kind, provider: CalendarProvider()) { entry in
      CalendarNowView(entry: entry)
    }
    .configurationDisplayName("Calendar now")
    .description("All that is left of today and its free time, with a way to join.")
    .supportedFamilies(.everySize)
    .contentMarginsDisabled()
  }
}

extension CalendarNow {
  /// The widget gallery's preview; never shown as a real calendar.
  static var sample: CalendarNow {
    let now = Date()
    func at(_ minutes: Double) -> String {
      ISO8601DateFormatter().string(from: now.addingTimeInterval(minutes * 60))
    }
    var sample = CalendarNow(
      generatedAt: at(0), timeZone: TimeZone.current.identifier,
      date: CalendarTodayLoader.localDate(TimeZone.current.identifier, now: now),
      next: Event(id: "a", title: "Design review", startsAt: at(42), endsAt: at(87)),
      happeningNow: [],
      later: [
        Event(id: "b", title: "Lunch", startsAt: at(150), endsAt: at(195)),
        Event(id: "c", title: "Standup", startsAt: at(300), endsAt: at(330)),
      ],
      freeBlocks: [Span(startsAt: at(330), endsAt: at(510), minutes: 180)], meals: [],
      overload: nil, nothingLeft: false)
    sample.coverage = Coverage(complete: true, reasons: [])
    return sample
  }
}
