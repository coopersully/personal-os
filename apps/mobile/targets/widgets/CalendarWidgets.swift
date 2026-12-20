import SwiftUI
import WidgetKit

// Calendar on the iPhone: "next" (Home Screen small, Lock Screen inline and rectangular) and "now"
// (Home Screen medium). Both read Calendar's redacted today answer, so private events are "Busy";
// with "Hide titles on the Lock Screen" on, Lock Screen widgets show every event as Busy. The
// layout mirrors the Mac's Calendar now widget (#507). No agent content.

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
  /// next event so "in N min" on the Lock Screen stays right; the Home Screen counts with a timer.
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
    var dates = [now]
    if case .ready(let today, _) = state {
      var calendar = Calendar(identifier: .gregorian)
      calendar.timeZone = TimeZone(identifier: today.timeZone) ?? .current
      let midnight =
        calendar.date(byAdding: .day, value: 1, to: calendar.startOfDay(for: now))
        ?? now.addingTimeInterval(86400)
      dates += today.boundaries(after: now).filter { $0 < midnight }
      if let start = today.at(now).next?.start {
        let minutes = min(60, Int(start.timeIntervalSince(now) / 60))
        dates += (1...max(1, minutes)).map { now.addingTimeInterval(Double($0) * 60) }
          .filter { $0 < start }
      }
      dates.append(midnight)
    }
    return Array(Set(dates)).sorted().prefix(120).map {
      CalendarEntry(date: $0, state: state, hideLockScreenTitles: hide)
    }
  }
}

private let calendarAccent = Color("CalendarAccent")

private func time(_ date: Date?) -> String {
  date?.formatted(date: .omitted, time: .shortened) ?? ""
}

/// Messages for every state but a ready answer, matching the Mac widget.
private func message(_ state: CalendarEntry.State) -> String? {
  switch state {
  case .ready: return nil
  case .signedOut: return "sign in to see your day"
  case .locked: return "unlock to see your calendar"
  case .unavailable: return "can't read your calendar"
  }
}

/// "next" with a live countdown, or "now" with time left, then the title and its span.
struct CalendarHeadline: View {
  let event: CalendarNow.Event
  let next: Bool
  let now: Date
  let titleLines: Int
  var body: some View {
    let start = event.start ?? now
    let end = event.end ?? now
    HStack(alignment: .firstTextBaseline) {
      Text(next ? "next" : "now").font(.caption.weight(.semibold)).foregroundStyle(calendarAccent)
      Spacer(minLength: 4)
      // A system timer keeps counting without a timeline refresh.
      Group {
        if next {
          Text("in ") + Text(timerInterval: now...max(start, now), countsDown: true)
        } else {
          Text("ends in ") + Text(timerInterval: now...max(end, now), countsDown: true)
        }
      }
      .font(.caption.monospacedDigit()).foregroundStyle(.secondary).lineLimit(1)
    }
    Text(event.title).font(.headline).lineLimit(titleLines)
    HStack(spacing: 8) {
      Text("\(time(event.start)) – \(time(event.end))").font(.caption)
        .foregroundStyle(.secondary).lineLimit(1)
      if let url = calendarJoinURL(event.joinUrl) {
        Link(destination: url) {
          Text("join").font(.caption.weight(.semibold)).foregroundStyle(calendarAccent)
        }
      }
    }
  }
}

struct CalendarHomeView: View {
  let entry: CalendarEntry
  let medium: Bool
  var body: some View {
    VStack(alignment: .leading, spacing: 5) {
      switch entry.state {
      case .ready(let today, let stale):
        let m = today.at(entry.date)
        if let next = m.next {
          CalendarHeadline(event: next, next: true, now: entry.date, titleLines: medium ? 1 : 2)
        } else if let current = m.current {
          CalendarHeadline(event: current, next: false, now: entry.date, titleLines: medium ? 1 : 2)
        } else {
          Text("calendar").font(.caption.weight(.semibold)).foregroundStyle(calendarAccent)
          Text(today.noNextLabel).font(.callout).foregroundStyle(.secondary)
        }
        if medium {
          ForEach(Array(m.rows.prefix(m.flag == nil ? 3 : 2))) { row in
            switch row {
            case .event(let e):
              HStack(spacing: 6) {
                Text(time(e.start)).font(.caption.monospacedDigit()).foregroundStyle(.secondary)
                  .frame(width: 62, alignment: .leading)
                Text(e.title).font(.caption).lineLimit(1)
              }
            case .free(let until, let minutes):
              Text("\(calendarDurationText(minutes: minutes)) free until \(time(until))")
                .font(.caption).foregroundStyle(.secondary).lineLimit(1)
            }
          }
        }
        Spacer(minLength: 0)
        if medium, let flag = m.flag {
          Group {
            switch flag {
            case .noMealRoom(let meal): Text("no room for \(meal)")
            case .noBreak(let minutes, let until):
              Text("\(calendarDurationText(minutes: minutes)) with no break, until \(time(until))")
            }
          }
          .font(.caption2.weight(.medium)).foregroundStyle(calendarAccent).lineLimit(1)
        }
        if stale { Text("may be outdated").font(.caption2).foregroundStyle(.secondary) }
      default:
        Text("calendar").font(.caption.weight(.semibold)).foregroundStyle(calendarAccent)
        Text(message(entry.state) ?? "").font(.callout).foregroundStyle(.secondary)
        Spacer(minLength: 0)
      }
    }
    .frame(maxWidth: .infinity, maxHeight: .infinity, alignment: .topLeading)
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
        Text(today.noNextLabel)
      }
    } else {
      Text(message(entry.state) ?? "")
    }
  }
}

/// The next event and its time, then the free time after it.
struct CalendarRectangularView: View {
  let entry: CalendarEntry
  var body: some View {
    VStack(alignment: .leading, spacing: 1) {
      if let (today, stale) = lockScreenToday(entry) {
        let m = today.at(entry.date)
        if let event = m.next ?? m.current {
          Text(event.title).font(.headline).lineLimit(1).privacySensitive().widgetAccentable()
          Text(
            m.next == nil
              ? "now · until \(time(event.end))" : "\(time(event.start)) – \(time(event.end))"
          )
          .font(.caption).lineLimit(1)
        } else {
          Text(today.noNextLabel).font(.headline).widgetAccentable()
        }
        if stale {
          Text("may be outdated").font(.caption).foregroundStyle(.secondary).lineLimit(1)
        } else if let free = m.free.first {
          Text("\(calendarDurationText(minutes: free.minutes)) free until \(time(free.until))")
            .font(.caption).foregroundStyle(.secondary).lineLimit(1)
        }
      } else {
        Text("calendar").font(.headline).widgetAccentable()
        Text(message(entry.state) ?? "").font(.caption)
      }
    }
    .frame(maxWidth: .infinity, alignment: .leading)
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
      default: CalendarHomeView(entry: entry, medium: false)
      }
    }
    .containerBackground(.background, for: .widget).widgetURL(calendarURL)
  }
}

struct CalendarNextWidget: Widget {
  let kind = "app.personal-os.mobile.calendar-next"
  var body: some WidgetConfiguration {
    StaticConfiguration(kind: kind, provider: CalendarProvider()) { CalendarNextView(entry: $0) }
      .configurationDisplayName("calendar next")
      .description("Your next event, how long until it starts and a way to join.")
      .supportedFamilies([.systemSmall, .accessoryInline, .accessoryRectangular])
  }
}

struct CalendarNowWidget: Widget {
  let kind = "app.personal-os.mobile.calendar-now"
  var body: some WidgetConfiguration {
    StaticConfiguration(kind: kind, provider: CalendarProvider()) { entry in
      CalendarHomeView(entry: entry, medium: true)
        .containerBackground(.background, for: .widget).widgetURL(calendarURL)
    }
    .configurationDisplayName("calendar now")
    .description("Your next event, then the rest of today and its free time.")
    .supportedFamilies([.systemMedium])
  }
}

extension CalendarNow {
  /// The widget gallery's preview; never shown as a real calendar.
  static var sample: CalendarNow {
    let now = Date()
    func at(_ minutes: Double) -> String {
      ISO8601DateFormatter().string(from: now.addingTimeInterval(minutes * 60))
    }
    return CalendarNow(
      generatedAt: at(0), timeZone: TimeZone.current.identifier, date: "",
      next: Event(id: "a", title: "design review", startsAt: at(12), endsAt: at(42)),
      happeningNow: [],
      later: [Event(id: "b", title: "Busy", startsAt: at(180), endsAt: at(210))],
      freeBlocks: [Span(startsAt: at(42), endsAt: at(180), minutes: 138)], meals: [],
      overload: nil, nothingLeft: false)
  }
}
