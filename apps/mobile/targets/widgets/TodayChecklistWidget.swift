import AppIntents
import SwiftUI
import WidgetKit

// Today's tasks and reminders on the iPhone Home Screen: one stone for each, solid once it is
// finished, and the next ones as a checklist. Items due today in time order, then earlier unfinished
// items as ordinary rows; only a task whose deadline has passed says "Late". Tapping a circle checks
// the item off without opening nohmi; tapping a row opens it, and the rest opens Today. An empty list
// is the success state: "Clear for today".

struct CompleteChecklistItemIntent: AppIntent {
  static var title: LocalizedStringResource = "Check off"
  static var isDiscoverable = false
  static var authenticationPolicy: IntentAuthenticationPolicy = .requiresAuthentication
  @Parameter(title: "Item") var itemId: String
  @Parameter(title: "Kind") var kind: String
  @Parameter(title: "Snapshot") var generation: String
  init() {}
  init(_ item: TodayChecklistItem, generation: String) {
    self.generation = generation
    itemId = item.id
    kind = item.kind.rawValue
  }
  func perform() async throws -> some IntentResult {
    guard let kind = TodayChecklistItem.Kind(rawValue: kind) else {
      throw TodayChecklistLoader.Failure.stale
    }
    try await TodayChecklistLoader.live.complete(id: itemId, kind: kind, generation: generation)
    return .result()
  }
}

struct TodayChecklistEntry: TimelineEntry {
  enum State {
    case ready(TodayChecklistSnapshot, interactive: Bool)
    case count(Int)
    case signedOut
    case locked
    case unavailable
  }
  let date: Date
  let state: State
}

struct TodayChecklistProvider: TimelineProvider {
  func placeholder(in context: Context) -> TodayChecklistEntry {
    TodayChecklistEntry(date: Date(), state: .ready(.sample, interactive: true))
  }
  func getSnapshot(in context: Context, completion: @escaping (TodayChecklistEntry) -> Void) {
    if context.isPreview { return completion(placeholder(in: context)) }
    Task { completion(await entry()) }
  }
  func getTimeline(
    in context: Context, completion: @escaping (Timeline<TodayChecklistEntry>) -> Void
  ) {
    Task {
      let first = await entry()
      // Rows are computed from the snapshot at each entry's date, so the list rolls over at
      // midnight even when WidgetKit defers the read requested for 30 minutes from now.
      var entries = [first]
      if case .ready = first.state,
        let midnight = TodayChecklistSnapshot.nextMidnight(after: first.date)
      {
        entries.append(TodayChecklistEntry(date: midnight, state: first.state))
      }
      completion(Timeline(entries: entries, policy: .after(first.date.addingTimeInterval(30 * 60))))
    }
  }
  private func entry() async -> TodayChecklistEntry {
    let state: TodayChecklistEntry.State
    do {
      switch try await TodayChecklistLoader.live.load() {
      case .ready(let snapshot, let interactive): state = .ready(snapshot, interactive: interactive)
      case .count(let count): state = .count(count)
      }
    } catch TodayChecklistLoader.Failure.signedOut {
      state = .signedOut
    } catch TodayChecklistLoader.Failure.locked {
      state = .locked
    } catch {
      state = .unavailable
    }
    return TodayChecklistEntry(date: Date(), state: state)
  }
}

private let tasksViolet = Color(hex: 0x7928ff)

struct TodayChecklistView: View {
  let entry: TodayChecklistEntry
  @Environment(\.widgetFamily) private var family
  var body: some View {
    Group {
      if family == .accessoryCircular {
        TodayChecklistCircular(entry: entry)
      } else if family.isOnLockScreen {
        TodayChecklistLock(entry: entry, family: family)
      } else {
        TodayChecklistHome(entry: entry, family: family)
      }
    }
    .widgetURL(todayChecklistTodayURL)
  }
}

func checklistMessage(_ state: TodayChecklistEntry.State) -> String {
  switch state {
  case .ready, .count: return ""
  case .signedOut: return "Sign in to see your day"
  case .locked: return "Unlock to see your day"
  case .unavailable: return "Open nohmi to see your day"
  }
}

/// Counts only, so it shows on a locked iPhone.
struct TodayChecklistCircular: View {
  let entry: TodayChecklistEntry
  var body: some View {
    switch entry.state {
    case .ready(let snapshot, let interactive):
      let story = TasksStory(
        open: snapshot.rows(now: entry.date).count, finished: snapshot.finished(now: entry.date))
      if story.open > 0 {
        circle(story, dim: !interactive)
      } else {
        WidgetLockCircle(marks: WidgetArt.Lock.check, label: "Clear for today", dim: !interactive)
      }
    case .count(let count): circle(TasksStory(open: count, finished: nil), dim: true)
    default:
      WidgetLockCircle(marks: WidgetArt.Lock.check, label: checklistMessage(entry.state), dim: true)
    }
  }
  private func circle(_ story: TasksStory, dim: Bool) -> some View {
    WidgetLockCircle(
      marks: WidgetArt.Lock.stones(story.stones, number: story.open), label: story.spoken, dim: dim)
  }
}

struct TodayChecklistHome: View {
  let entry: TodayChecklistEntry
  let family: WidgetFamily
  @Environment(\.redactionReasons) private var redaction
  private var limit: Int { family.rows }
  var body: some View {
    switch entry.state {
    case .ready(let snapshot, let interactive):
      let rows = snapshot.rows(now: entry.date)
      let hidden = redaction.contains(.privacy)
      let generation = interactive ? snapshot.generation : nil
      TasksPicture(
        story: TasksStory(open: rows.count, finished: snapshot.finished(now: entry.date)),
        family: family, rowCount: hidden ? 0 : min(rows.count, max(1, limit)), isFresh: interactive
      ) { frame in
        if !hidden, let next = rows.first {
          HStack(spacing: frame(7)) {
            if let generation {
              check(next, generation, color: .white, plain: true).scaleEffect(0.86)
            }
            Text(next.item.title).font(.system(size: frame(13.5), weight: .semibold)).lineLimit(1)
              .privacySensitive()
          }
        }
      } rows: { frame in
        ForEach(rows.prefix(limit)) { row in
          TaskLine(
            title: row.item.title, detail: detail(row), url: todayChecklistItemURL(row.item),
            plain: frame.plain
          ) {
            if let generation {
              check(row, generation, color: tasksViolet, plain: frame.plain)
            }
          }
          .frame(
            height: frame(WidgetRowHeight.tasks(family, min(rows.count, limit))))
          .privacySensitive()
        }
        // Room left on the sheet goes to the next deadline.
        if family == .systemMedium, rows.count < limit,
          let next = snapshot.comingUp(now: entry.date).flatMap({ TodayChecklistText.comingUp($0) })
        {
          Text(next).font(.system(size: frame(12)))
            .foregroundStyle(frame.plain ? .white : WidgetSheet.quiet).lineLimit(1)
            .frame(maxWidth: .infinity, alignment: .leading).padding(.top, frame(6))
            .privacySensitive()
        }
      }
    case .count(let count):
      TasksPicture(
        story: TasksStory(open: count, finished: nil), family: family, rowCount: 0, isFresh: false,
        note: "Last saved count"
      ) { _ in
        EmptyView()
      } rows: { _ in
        EmptyView()
      }
    default: WidgetPicture(story: .message(checklistMessage(entry.state), nil), family: family)
    }
  }

  private func check(
    _ row: TodayChecklistRow, _ generation: String, color: Color, plain: Bool
  ) -> some View {
    Button(intent: CompleteChecklistItemIntent(row.item, generation: generation)) {
      WidgetCheck(color: color, plain: plain)
    }
    .buttonStyle(.plain)
    .accessibilityLabel("Check off \(row.item.title)")
  }
  private func detail(_ row: TodayChecklistRow) -> String? {
    row.late ? "Late" : row.dueToday ? TodayChecklistText.time(row.displayAt) : nil
  }
}

struct TodayChecklistWidget: Widget {
  let kind = "app.personal-os.mobile.today-checklist"
  var body: some WidgetConfiguration {
    StaticConfiguration(kind: kind, provider: TodayChecklistProvider()) { entry in
      TodayChecklistView(entry: entry)
    }
    .configurationDisplayName("Today’s checklist")
    .description("One stone for each thing today. Tap a circle to check one off.")
    .supportedFamilies(.everySize)
    .contentMarginsDisabled()
  }
}

extension TodayChecklistSnapshot {
  /// The widget gallery's preview; never shown as real tasks.
  static var sample: TodayChecklistSnapshot {
    let start = Calendar.current.startOfDay(for: Date())
    func at(_ hours: Double) -> String {
      ISO8601DateFormatter().string(from: start.addingTimeInterval(hours * 3600))
    }
    func item(_ id: String, _ kind: TodayChecklistItem.Kind, _ title: String, _ hours: Double)
      -> TodayChecklistItem
    {
      TodayChecklistItem(id: id, kind: kind, title: title, dueAt: at(hours))
    }
    return TodayChecklistSnapshot(
      version: 1, generatedAt: at(9),
      items: [
        item("1", .reminder, "Take vitamins", 9), item("2", .task, "Send rent", 12),
        item("3", .task, "Call the dentist", 17), item("4", .task, "File receipts", -30),
        item("5", .task, "Renew passport", 50),
      ], finishedToday: 4)
  }
}
