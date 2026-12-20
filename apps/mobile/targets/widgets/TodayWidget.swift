import AppIntents
import SwiftUI
import WidgetKit

// Today on the iPhone: the one-line verdict first, then what needs the person. Lock Screen
// widgets show counts only unless "Show titles on lock screen" is on; Home Screen titles are
// privacy-sensitive, so a locked phone (StandBy) redacts them under the same setting. A stale
// glance shows "Last checked 6:10" in place of the verdict, never "You're clear".

struct TodayEntry: TimelineEntry {
  enum State {
    case ready(TodayGlance, stale: Bool)
    case signedOut
    case locked
    case unavailable
  }
  let date: Date
  let state: State
  var titlesAtLoad = false
  // A queued entry must also respect a later opt-out when WidgetKit renders it.
  var showTitlesWhenLocked: Bool {
    titlesAtLoad && (generation == nil || TodayWidgetSettings.showTitlesWhenLocked)
  }
  var generation: String?
}

struct TodayProvider: TimelineProvider {
  func placeholder(in context: Context) -> TodayEntry {
    TodayEntry(date: Date(), state: .ready(.sample, stale: false), titlesAtLoad: true)
  }
  func getSnapshot(in context: Context, completion: @escaping (TodayEntry) -> Void) {
    if context.isPreview { return completion(placeholder(in: context)) }
    Task { completion(await entry()) }
  }
  func getTimeline(in context: Context, completion: @escaping (Timeline<TodayEntry>) -> Void) {
    Task {
      let first = await entry()
      // WidgetKit may defer our reload. Expire private rows and the verdict independently.
      if case .ready(let glance, _) = first.state, let expiry = glance.expiresAt {
        let expired = TodayEntry(date: expiry, state: .unavailable)
        completion(Timeline(entries: [first, expired], policy: .after(expiry)))
      } else {
        completion(Timeline(entries: [first], policy: .after(first.date.addingTimeInterval(900))))
      }
    }
  }
  private func entry() async -> TodayEntry {
    let state: TodayEntry.State
    do {
      let result = try await TodayGlanceLoader.load()
      try result.session.requireCurrent(NohmiWidgetAPI.current)
      return TodayEntry(
        date: Date(), state: .ready(result.glance, stale: result.stale),
        titlesAtLoad: TodayWidgetSettings.showTitlesWhenLocked,
        generation: result.session.generation)
    } catch NohmiWidgetAPI.Failure.signedOut {
      state = .signedOut
    } catch NohmiWidgetAPI.Failure.locked {
      state = .locked
    } catch {
      state = .unavailable
    }
    return TodayEntry(date: Date(), state: state)
  }
}

private let todayAccent = Color("TodayAccent")

/// Messages for every state but a ready glance, shortest first for the Lock Screen.
private func todayMessage(_ state: TodayEntry.State) -> String {
  switch state {
  case .ready: return ""
  case .signedOut: return "Open nohmi to sign in"
  case .locked: return "Unlock to check your day"
  case .unavailable: return "Today isn't available right now"
  }
}

/// A verdict that is not a fresh "clear" or "needs you" is drawn as secondary text.
private func verdictStyle(_ glance: TodayGlance) -> HierarchicalShapeStyle {
  glance.verdict.kind == .needsYou || glance.verdict.kind == .clear ? .primary : .secondary
}

struct TodayWidgetView: View {
  let entry: TodayEntry
  @Environment(\.widgetFamily) private var family
  var body: some View {
    Group {
      if let generation = entry.generation, generation != NohmiWidgetAPI.current?.generation {
        Text("Open nohmi to refresh")
      } else {
        content
      }
    }.containerBackground(.background, for: .widget).widgetURL(todayURL)
  }
  @ViewBuilder private var content: some View {
    switch family {
    case .accessoryInline: TodayInline(entry: entry)
    case .accessoryRectangular: TodayRectangular(entry: entry)
    default: TodayHome(entry: entry, family: family)
    }
  }
}

/// One line above the clock, with schedule details only by opt-in.
struct TodayInline: View {
  let entry: TodayEntry
  var body: some View {
    switch entry.state {
    case .ready(let glance, _):
      Text(TodayGlanceText.lockLine(glance, showTitles: entry.showTitlesWhenLocked))
    default:
      Text(todayMessage(entry.state))
    }
  }
}

/// The verdict, with optional item and event titles.
struct TodayRectangular: View {
  let entry: TodayEntry
  var body: some View {
    VStack(alignment: .leading, spacing: 1) {
      switch entry.state {
      case .ready(let glance, _):
        Text(TodayGlanceText.verdictLine(glance)).font(.headline).widgetAccentable()
          .lineLimit(1)
        if entry.showTitlesWhenLocked {
          ForEach(glance.hidingFinances().needsYou.prefix(2)) { item in
            Text(item.title).font(.caption).lineLimit(1)
          }
          if let event = glance.nextEvent,
            let time = TodayGlanceText.nextTime(event, timeZone: glance.timeZone)
          {
            Text("\(event.title) · \(time)").font(.caption).foregroundStyle(.secondary).lineLimit(1)
          }
        }
      default:
        Text("Today").font(.headline).widgetAccentable()
        Text(todayMessage(entry.state)).font(.caption)
      }
    }
    .frame(maxWidth: .infinity, alignment: .leading)
  }
}

struct TodayHome: View {
  let entry: TodayEntry
  let family: WidgetFamily
  var body: some View {
    VStack(alignment: .leading, spacing: family == .systemSmall ? 4 : 5) {
      switch entry.state {
      case .ready(let glance, let stale):
        Text(TodayGlanceText.verdictLine(glance))
          .font(family == .systemSmall ? .headline : .subheadline.weight(.semibold))
          .foregroundStyle(verdictStyle(glance)).lineLimit(2)
        if family == .systemSmall {
          small(glance)
        } else {
          medium(glance, stale: stale)
        }
        Spacer(minLength: 0)
        footer(glance, stale: stale)
      default:
        Text("Today").font(.headline).foregroundStyle(todayAccent)
        Spacer(minLength: 0)
        Text(todayMessage(entry.state)).font(.callout).foregroundStyle(.secondary)
        Spacer(minLength: 0)
      }
    }
    .frame(maxWidth: .infinity, alignment: .leading)
  }

  @ViewBuilder private func small(_ glance: TodayGlance) -> some View {
    if let first = glance.needsYou.first {
      Text(first.title).font(.caption).lineLimit(2)
        .privacySensitive(!entry.showTitlesWhenLocked || first.workspace == "finances")
    }
  }

  @ViewBuilder private func medium(_ glance: TodayGlance, stale: Bool) -> some View {
    let canAnswer = !stale && entry.generation != nil && glance.isCurrent(at: Date())
    ForEach(TodayGlanceText.rows(glance).prefix(3)) { item in
      TodayRow(
        item: item, generation: entry.generation ?? "",
        decision: canAnswer ? glance.scheduleDecision(for: item) : nil,
        showTitlesWhenLocked: entry.showTitlesWhenLocked)
    }
  }

  @ViewBuilder private func footer(_ glance: TodayGlance, stale: Bool) -> some View {
    let next = glance.nextEvent.map { event -> String in
      let time = TodayGlanceText.nextTime(event, timeZone: glance.timeZone)?.capitalizedFirst ?? ""
      return family == .systemSmall ? time : [event.title, time].joined(separator: " · ")
    }
    let parts = [next, stale ? "May be outdated" : nil].compactMap { $0 }.filter { !$0.isEmpty }
    if !parts.isEmpty {
      Link(destination: todayLinkURL(glance.nextEvent?.path ?? "/today")) {
        Text(parts.joined(separator: " · ")).font(.caption2).foregroundStyle(.secondary)
          .lineLimit(1).privacySensitive(!entry.showTitlesWhenLocked)
      }
    }
  }
}

/// One medium-widget row: the title opens its record; a check or Yes/No acts in place.
struct TodayRow: View {
  let item: TodayGlanceItem
  let generation: String
  let decision: TodayScheduleDecision?
  let showTitlesWhenLocked: Bool
  var body: some View {
    HStack(alignment: .center, spacing: 6) {
      if item.action == "complete", item.kind == "task" || item.kind == "reminder" {
        Button(
          intent: CompleteTodayItemIntent(
            generation: generation, kind: item.kind, recordId: item.recordId)
        ) {
          Image(systemName: "circle").font(.body).foregroundStyle(.secondary)
        }
        .buttonStyle(.plain)
        .accessibilityLabel("Check off")
      }
      Link(destination: todayLinkURL(item.path)) {
        VStack(alignment: .leading, spacing: 0) {
          Text(item.title).font(.caption.weight(.medium)).lineLimit(1)
            .privacySensitive(!showTitlesWhenLocked || item.workspace == "finances")
          if let context = item.context {
            Text(context).font(.caption2).foregroundStyle(.secondary).lineLimit(1)
              .privacySensitive()
          }
        }
        .frame(maxWidth: .infinity, alignment: .leading)
      }
      if let decision {
        Button(
          intent: AnswerTodayDecisionIntent(
            generation: generation, decision: decision, accept: true)
        ) { Text("Yes").font(.caption2.weight(.semibold)) }
        .buttonStyle(.bordered).tint(todayAccent)
        Button(
          intent: AnswerTodayDecisionIntent(
            generation: generation, decision: decision, accept: false)
        ) { Text("No").font(.caption2.weight(.semibold)) }
        .buttonStyle(.bordered)
      }
    }
  }
}

struct TodayWidget: Widget {
  let kind = "app.personal-os.mobile.today"
  var body: some WidgetConfiguration {
    StaticConfiguration(kind: kind, provider: TodayProvider()) { entry in
      TodayWidgetView(entry: entry)
    }
    .configurationDisplayName("Today")
    .description("What needs you today. Check things off without opening nohmi.")
    .supportedFamilies([.systemSmall, .systemMedium, .accessoryInline, .accessoryRectangular])
  }
}

extension String {
  /// "next 3:00" → "Next 3:00".
  fileprivate var capitalizedFirst: String { prefix(1).uppercased() + dropFirst() }
}

extension TodayGlance {
  /// The widget gallery's preview; never shown as real data.
  static var sample: TodayGlance {
    let now = Date()
    let iso = ISO8601DateFormatter()
    func row(_ n: Int, _ title: String, _ context: String, kind: String, action: String)
      -> TodayGlanceItem
    {
      TodayGlanceItem(
        id: "sample:\(n)", workspace: "tasks", kind: kind, recordId: "sample-\(n)", title: title,
        context: context, urgency: "overdue", at: nil, path: "/today", action: action, reason: nil)
    }
    return TodayGlance(
      version: 1,
      verdict: TodayGlanceVerdict(kind: .needsYou, count: 2, lastCheckedAt: iso.string(from: now)),
      needsYou: [
        row(1, "Pay the electric bill", "Due 3:00 PM", kind: "task", action: "complete"),
        row(2, "Call the dentist", "Overdue", kind: "reminder", action: "complete"),
      ],
      checklist: [],
      nextEvent: TodayGlanceNextEvent(
        recordId: "sample-event", title: "Standup",
        startsAt: iso.string(from: now.addingTimeInterval(3600)),
        endsAt: iso.string(from: now.addingTimeInterval(5400)), location: nil, leaveBy: nil,
        path: "/today"),
      money: nil, handledCount: 12, sources: [], agentConnected: false,
      timeZone: TimeZone.current.identifier, generatedAt: iso.string(from: now))
  }
}
