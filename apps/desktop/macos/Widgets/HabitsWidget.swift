import AppIntents
import SwiftUI
import WidgetKit

// Habits: the week as seven stones, and one tap to check today's off. Shared by the Mac widget
// bundle and the iPhone widget extension. Habits marked private never reach a widget.

/// Checks off one habit for one day. Another device having done it first is not an error.
struct CheckInHabitIntent: AppIntent {
  static var title: LocalizedStringResource = "Check in a habit"
  static var isDiscoverable = false
  static var authenticationPolicy: IntentAuthenticationPolicy = .requiresAuthentication
  @Parameter(title: "Habit") var habit: String
  @Parameter(title: "Day") var date: String
  @Parameter(title: "Session") var identity: String
  init() {}
  init(habit: String, date: String, identity: String) {
    self.habit = habit
    self.date = date
    self.identity = identity
  }
  func perform() async throws -> some IntentResult {
    guard UUID(uuidString: habit) != nil else {
      throw NativeError.message("Open nohmi to check this one in.")
    }
    _ = try await WidgetSource.send(
      "POST", "/v1/habits/\(habit)/check-ins",
      body: ["entryId": UUID().uuidString.lowercased(), "date": date, "value": true], as: identity)
    WidgetCenter.shared.reloadTimelines(ofKind: HabitsWidget.kind)
    return .result()
  }
}

struct HabitsEntry: TimelineEntry {
  let date: Date
  let read: WidgetRead<HabitWeek>
  /// Who the week was read for. Previews have none, and nothing to press.
  var identity: String?
  var isPreview = false
  /// Checked again when it is drawn, so a sign-out or Tasks turned off since then wins.
  var current: WidgetRead<HabitWeek> {
    if !isPreview, let closed = WidgetSource.habitsClosed { return .failed(closed) }
    return read.shown(readFor: identity, signedIn: WidgetSource.identity, isPreview: isPreview)
  }
}

struct HabitsProvider: TimelineProvider {
  func placeholder(in context: Context) -> HabitsEntry {
    HabitsEntry(date: Date(), read: .ready(.sample(), stale: false), isPreview: true)
  }
  func getSnapshot(in context: Context, completion: @escaping (HabitsEntry) -> Void) {
    if context.isPreview { return completion(placeholder(in: context)) }
    Task { completion(await entry()) }
  }
  func getTimeline(in context: Context, completion: @escaping (Timeline<HabitsEntry>) -> Void) {
    Task {
      let first = await entry()
      var entries = [first]
      // A new day opens every habit again, even when WidgetKit puts off the next read.
      if case .ready(let week, _) = first.read {
        var calendar = Calendar(identifier: .gregorian)
        calendar.timeZone = week.midnightZone
        if let midnight = calendar.dateInterval(of: .day, for: first.date)?.end {
          entries.append(HabitsEntry(date: midnight, read: first.read, identity: first.identity))
        }
      }
      completion(Timeline(entries: entries, policy: .after(first.date.addingTimeInterval(1800))))
    }
  }
  private func entry() async -> HabitsEntry {
    let identity = WidgetSource.identity
    let read = await WidgetSource.reader("habits", closed: { WidgetSource.habitsClosed }) {
      try HabitWeek.decode(await WidgetSource.send("GET", "/v1/habits", as: $0))
    }.load(for: identity)
    return HabitsEntry(date: Date(), read: read, identity: identity)
  }
}

struct HabitsContent: View {
  let entry: HabitsEntry
  let family: WidgetFamily
  @Environment(\.redactionReasons) private var redaction
  private var hidden: Bool { redaction.contains(.privacy) }

  var body: some View {
    switch entry.current {
    case .failed(let failure):
      WidgetPicture(story: .failed(failure, page: "habits", workspace: "Tasks"), family: family)
    case .ready(let week, let stale):
      let habits = HabitsStory(week: week, now: entry.date, stale: stale)
      let today = week.today(entry.date)
      let rows = hidden || today == nil ? [] : Array(habits.rows.prefix(family.rows))
      WidgetBoard(story: habits.story(hidden: hidden), family: family, count: rows.count) {
        frame, height in
        ForEach(rows, id: \.habit.id) { habit, isDone in
          HStack(spacing: 9) {
            mark(habit, isDone: isDone, today: stale ? nil : today, plain: frame.plain)
            Link(destination: WidgetSource.url(.habit(habit.id))) {
              WidgetRow(title: habit.name, detail: habit.progress, plain: frame.plain) {
                EmptyView()
              } trailing: {
                EmptyView()
              }
            }
            .accessibilityElement(children: .combine)
          }
          .frame(height: height)
        }
        .privacySensitive()
      }
    }
  }

  @ViewBuilder private func mark(
    _ habit: HabitWeek.Habit, isDone: Bool, today: String?, plain: Bool
  ) -> some View {
    let violet = Color(hex: 0x7928ff)
    if isDone {
      // Done for the day, or for the week.
      Image(systemName: "checkmark").font(.system(size: 11, weight: .bold))
        .foregroundStyle(plain ? .black : .white).frame(width: 22, height: 22)
        .background(plain ? .white : violet, in: Circle()).accessibilityLabel("Done")
    } else if habit.isCheckOff, let today, let identity = entry.identity {
      Button(intent: CheckInHabitIntent(habit: habit.id, date: today, identity: identity)) {
        WidgetCheck(color: violet, plain: plain)
      }
      .buttonStyle(.plain).accessibilityLabel("Check in \(habit.name)")
    } else {
      WidgetCheck(color: violet, plain: plain).opacity(habit.isCheckOff ? 1 : 0.45)
        .accessibilityHidden(true)
    }
  }
}

struct HabitsWidget: Widget {
  nonisolated static let kind = "app.personal-os.habits"
  var body: some WidgetConfiguration {
    StaticConfiguration(kind: Self.kind, provider: HabitsProvider()) { HabitsView(entry: $0) }
      .configurationDisplayName("Habits")
      .description("Your week as seven stones. Tap a circle to check one in.")
      .supportedFamilies(.everySize)
      .contentMarginsDisabled()
  }
}

struct HabitsView: View {
  let entry: HabitsEntry
  @Environment(\.widgetFamily) private var family
  var body: some View { content.widgetURL(WidgetSource.url(.habits)) }
  @ViewBuilder private var content: some View {
    #if os(iOS)
      if family.isOnLockScreen {
        HabitsLock(entry: entry, family: family)
      } else {
        HabitsContent(entry: entry, family: family)
      }
    #else
      HabitsContent(entry: entry, family: family)
    #endif
  }
}

/// Where a widget that reads its own page opens.
enum WidgetPlace { case page(String), habits, habit(String), notes, note(String) }

extension WidgetStory {
  static func failed(_ failure: WidgetReadFailure, page: String, workspace: String) -> WidgetStory {
    switch failure {
    case .signedOut: return .message("Sign in to nohmi", "Then your \(page) show here.")
    case .locked: return .message("Unlock to see your \(page)", nil)
    case .noAccess: return .message("No access to \(workspace)", "This account can\u{2019}t open it.")
    case .notFound: return .message("That note is gone", "Hold the widget to pick another.")
    case .needsSetup: return .message("Finish setup", "Open nohmi once so this widget can read.")
    case .turnedOff:
      return .message("\(workspace) is off for widgets", "Turn it on in nohmi\u{2019}s settings.")
    case .unavailable: return .message("Can\u{2019}t check right now", "Open nohmi to try again.")
    }
  }
}

extension HabitWeek {
  /// The widget gallery's preview; never shown as real habits.
  static func sample(now: Date = Date()) -> HabitWeek {
    var calendar = Calendar(identifier: .gregorian)
    calendar.firstWeekday = 2
    let start = calendar.dateInterval(of: .weekOfYear, for: now)?.start ?? now
    let f = DateFormatter()
    f.locale = Locale(identifier: "en_US_POSIX")
    f.dateFormat = "yyyy-MM-dd"
    let today = f.string(from: now)
    func habit(_ name: String, _ target: Int, _ missed: Set<Int>, today done: Bool) -> Habit {
      let days = (0..<7).map { index -> Day in
        let date = f.string(from: calendar.date(byAdding: .day, value: index, to: start) ?? now)
        let logged = date < today ? !missed.contains(index) : date == today && done
        return Day(date: date, state: date > today ? "upcoming" : logged ? "logged" : "open")
      }
      return Habit(
        id: name, name: name, kind: "yes_no", daysPerWeek: target,
        week: Week(
          timeZone: TimeZone.current.identifier,
          completed: days.filter { $0.state == "logged" }.count, days: days))
    }
    return HabitWeek(habits: [
      habit("Read 20 pages", 7, [1], today: false), habit("Stretch", 6, [0], today: false),
      habit("Morning walk", 7, [], today: true),
    ])
  }
}
