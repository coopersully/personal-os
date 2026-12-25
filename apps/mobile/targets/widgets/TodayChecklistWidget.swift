import AppIntents
import SwiftUI
import WidgetKit

// "today" on the iPhone Home Screen: tasks and reminders as one checklist. Items due today in time
// order, then earlier unfinished items as ordinary rows; only a task whose deadline has passed says
// "late". Tapping a circle checks the item off without opening nohmi; tapping a row opens it, and
// the header opens Today. An empty list is the success state: "clear for today".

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

private let tasksAccent = Color("TasksAccent")

struct TodayChecklistView: View {
  let entry: TodayChecklistEntry
  @Environment(\.widgetFamily) private var family
  @Environment(\.redactionReasons) private var redaction
  private var limit: Int { 3 }
  var body: some View {
    VStack(alignment: .leading, spacing: 6) {
      switch entry.state {
      case .ready(let snapshot, let interactive):
        let rows = snapshot.rows(now: entry.date)
        header(TodayChecklistText.left(rows.count))
        if redaction.contains(.privacy) {
          Spacer(minLength: 0)
        } else if rows.isEmpty {
          Spacer(minLength: 0)
          Text("clear for today").font(.title3.weight(.semibold))
          Spacer(minLength: 0)
        } else {
          ForEach(rows.prefix(limit)) { row in
            TodayChecklistRowView(
              row: row, family: family,
              generation: interactive ? snapshot.generation : nil
            ).privacySensitive()
          }
          Spacer(minLength: 0)
        }
        if !redaction.contains(.privacy) {
          footer(rows: rows, snapshot: snapshot).privacySensitive()
        }
      case .count(let count):
        header("\(count) left")
        Spacer(minLength: 0)
        Text("last saved count").font(.caption).foregroundStyle(.secondary)
      default:
        header(nil)
        Spacer(minLength: 0)
        Text(message(entry.state)).font(.callout).foregroundStyle(.secondary)
        Spacer(minLength: 0)
      }
    }
    .frame(maxWidth: .infinity, maxHeight: .infinity, alignment: .topLeading)
    .containerBackground(.background, for: .widget)
    .widgetURL(todayChecklistTodayURL)
  }

  private func header(_ left: String?) -> some View {
    Link(destination: todayChecklistTodayURL) {
      HStack(alignment: .firstTextBaseline) {
        Text("today").font(.headline).foregroundStyle(tasksAccent)
        Spacer(minLength: 4)
        if let left {
          Text(left).font(.caption.weight(.semibold)).foregroundStyle(tasksAccent)
        }
      }
    }
  }

  /// "2 more", and on the medium size one quiet line for a deadline coming up.
  @ViewBuilder private func footer(
    rows: [TodayChecklistRow], snapshot: TodayChecklistSnapshot
  ) -> some View {
    let more = rows.count > limit ? "\(rows.count - limit) more" : nil
    let next =
      family == .systemMedium
      ? snapshot.comingUp(now: entry.date).flatMap { TodayChecklistText.comingUp($0) } : nil
    let parts = [more, next].compactMap { $0 }
    if !parts.isEmpty {
      Text(parts.joined(separator: " · ")).font(.caption2).foregroundStyle(.secondary)
        .lineLimit(1)
    }
  }

  private func message(_ state: TodayChecklistEntry.State) -> String {
    switch state {
    case .ready, .count: return ""
    case .signedOut: return "sign in to see your day"
    case .locked: return "unlock to see your day"
    case .unavailable: return "open nohmi to see your day"
    }
  }
}

struct TodayChecklistRowView: View {
  let row: TodayChecklistRow
  let family: WidgetFamily
  let generation: String?
  var body: some View {
    HStack(spacing: 6) {
      if let generation {
        Button(intent: CompleteChecklistItemIntent(row.item, generation: generation)) {
          Image(systemName: "circle").font(.body).foregroundStyle(tasksAccent)
        }
        .buttonStyle(.plain)
        .accessibilityLabel("check off \(row.item.title)")
      }
      Link(destination: todayChecklistItemURL(row.item)) {
        HStack(alignment: .firstTextBaseline, spacing: 4) {
          Text(row.item.title).font(.subheadline).lineLimit(1)
            .frame(maxWidth: .infinity, alignment: .leading)
          if row.late {
            Text("late").font(.caption2).foregroundStyle(.secondary)
          } else if family == .systemMedium, row.dueToday,
            let time = TodayChecklistText.time(row.displayAt)
          {
            Text(time).font(.caption2.monospacedDigit()).foregroundStyle(.secondary)
          }
        }
      }
    }
  }
}

struct TodayChecklistWidget: Widget {
  let kind = "app.personal-os.mobile.today-checklist"
  var body: some WidgetConfiguration {
    StaticConfiguration(kind: kind, provider: TodayChecklistProvider()) { entry in
      TodayChecklistView(entry: entry)
    }
    .configurationDisplayName("today’s checklist")
    .description("your tasks and reminders for today. tap a circle to check one off.")
    .supportedFamilies([.systemSmall, .systemMedium])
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
        item("1", .reminder, "take vitamins", 9), item("2", .task, "send rent", 12),
        item("3", .task, "call the dentist", 17), item("4", .task, "file receipts", -30),
        item("5", .task, "renew passport", 50),
      ])
  }
}
