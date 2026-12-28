import AppIntents
import SwiftUI
import WidgetKit

// Today on the iPhone: the day in one sentence under its own sky, then what needs the person. The
// Lock Screen and a locked Home Screen show counts only unless "Show titles on lock screen" is on. A stale
// glance is gray and says the day may have changed, never "You're clear".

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
  /// What is on today, only for the drawing; its titles are never shown here.
  var calendar: CalendarNow?
}

struct TodayProvider: TimelineProvider {
  func placeholder(in context: Context) -> TodayEntry {
    TodayEntry(date: Date(), state: .ready(.sample, stale: false), titlesAtLoad: true, calendar: .sample)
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
      let asked = NohmiWidgetAPI.current
      async let day = try? CalendarTodayLoader.load()
      let result = try await TodayGlanceLoader.load()
      let calendar = await day
      try result.session.requireCurrent(NohmiWidgetAPI.current)
      return TodayEntry(
        date: Date(), state: .ready(result.glance, stale: result.stale),
        titlesAtLoad: TodayWidgetSettings.showTitlesWhenLocked,
        generation: result.session.generation,
        // Only a fresh answer, read for the same person.
        calendar: calendar.flatMap { $0.stale || asked != result.session ? nil : $0.today })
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

/// Messages for every state but a ready glance, shortest first for the Lock Screen.
func todayMessage(_ state: TodayEntry.State) -> String {
  switch state {
  case .ready: return ""
  case .signedOut: return "Open nohmi to sign in"
  case .locked: return "Unlock to check your day"
  case .unavailable: return "Today isn't available right now"
  }
}

struct TodayWidgetView: View {
  let entry: TodayEntry
  @Environment(\.widgetFamily) private var family
  var body: some View {
    Group {
      if let generation = entry.generation, generation != NohmiWidgetAPI.current?.generation {
        switch family {
        case .accessoryInline: Text("Open nohmi to refresh")
        case .accessoryRectangular: WidgetLockRectangle(title: "Today", detail: "Open nohmi to refresh")
        case .accessoryCircular:
          WidgetLockCircle(
            marks: WidgetArt.Lock.sun(now: 12, bars: []), label: "Open nohmi to refresh", dim: true)
        default: WidgetPicture(story: .message("Open nohmi to refresh", nil), family: family)
        }
      } else {
        content
      }
    }.widgetURL(todayURL)
  }
  @ViewBuilder private var content: some View {
    switch family {
    case .accessoryInline: TodayInline(entry: entry)
    case .accessoryRectangular:
      TodayRectangular(entry: entry).containerBackground(.clear, for: .widget)
    case .accessoryCircular: TodayCircular(entry: entry)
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

/// The sun where the day is now. What is still to come shows only by the same opt-in as titles.
struct TodayCircular: View {
  let entry: TodayEntry
  var body: some View {
    switch entry.state {
    case .ready(let glance, let stale):
      WidgetLockCircle(
        marks: WidgetArt.Lock.sun(
          now: TodayHeadline.hour(entry.date, timeZone: glance.timeZone),
          bars: entry.showTitlesWhenLocked ? entry.bars : []),
        label: TodayGlanceText.lockLine(glance, showTitles: entry.showTitlesWhenLocked),
        dim: stale)
    default:
      WidgetLockCircle(
        marks: WidgetArt.Lock.sun(now: 12, bars: []), label: todayMessage(entry.state), dim: true)
    }
  }
}

extension TodayEntry {
  var bars: [WidgetArt.Bar] {
    guard let calendar else { return [] }
    return CalendarStory(today: calendar, moment: calendar.at(date), now: date).bars
  }
}

struct TodayHome: View {
  let entry: TodayEntry
  let family: WidgetFamily
  @Environment(\.redactionReasons) private var redaction

  var body: some View {
    if case .ready(let glance, let stale) = entry.state {
      let locked = redaction.contains(.privacy)
      if locked, !entry.showTitlesWhenLocked {
        covered(glance, stale: stale)
      } else {
        // Allowing titles on a locked iPhone never includes money.
        day(locked ? glance.hidingFinances() : glance, stale: stale)
      }
    } else {
      WidgetPicture(story: .message(todayMessage(entry.state), nil), family: family)
    }
  }

  /// Counts only: no names, titles or times.
  private func covered(_ glance: TodayGlance, stale: Bool) -> some View {
    var headline = self.headline(glance, stale: stale)
    headline.title = TodayGlanceText.verdictLine(
      glance.effectiveVerdict(now: entry.date, hostStale: stale), timeZone: glance.timeZone,
      now: entry.date)
    headline.detail = nil
    var story = self.story(headline, glance, bars: [])
    story.titleIsPrivate = false
    return WidgetPicture(story: story, family: family)
  }

  private func headline(_ glance: TodayGlance, stale: Bool) -> TodayHeadline {
    TodayHeadline.make(
      glance, verdict: glance.effectiveVerdict(now: entry.date, hostStale: stale),
      now: entry.date)
  }
  private func story(_ headline: TodayHeadline, _ glance: TodayGlance, bars: [WidgetArt.Bar])
    -> WidgetStory
  {
    TodayStory.story(
      headline, hour: TodayHeadline.hour(entry.date, timeZone: glance.timeZone), bars: bars)
  }

  @ViewBuilder private func day(_ glance: TodayGlance, stale: Bool) -> some View {
    let story = self.story(headline(glance, stale: stale), glance, bars: entry.bars)
    let canAnswer = !stale && entry.generation != nil && glance.isCurrent(at: Date())
    let rows = Array(TodayGlanceText.rows(glance).prefix(family.rows))
    // One decision at a time, never a list of them.
    let asked = canAnswer ? rows.first { glance.scheduleDecision(for: $0) != nil } : nil
    if family == .systemMedium, let first = rows.first, first == asked,
      let decision = glance.scheduleDecision(for: first), let generation = entry.generation
    {
      WidgetPicture(story: story, family: family, wordsWidth: 126, artWidth: 126) { frame in
        WidgetQuestion(
          title: first.title, detail: first.context ?? "",
          isPrivate: !entry.showTitlesWhenLocked || first.workspace == "finances", frame: frame
        ) {
          TodayAnswer(generation: generation, decision: decision, frame: frame, height: 36)
        }
      }
    } else {
      WidgetBoard(story: story, family: family, count: rows.count) { frame, height in
        ForEach(rows) { item in
          TodayRow(
            item: item, generation: entry.generation ?? "",
            decision: item == asked ? glance.scheduleDecision(for: item) : nil,
            showTitlesWhenLocked: entry.showTitlesWhenLocked, frame: frame
          )
          .frame(height: height)
        }
      }
    }
  }
}

/// No, then Yes at the right, for the exact proposal shown.
struct TodayAnswer: View {
  let generation: String
  let decision: TodayScheduleDecision
  let frame: WidgetFrame
  let height: Double
  var body: some View {
    Button(
      intent: AnswerTodayDecisionIntent(
        generation: generation, decision: decision, accept: false)
    ) { WidgetAnswer(title: "No", frame: frame, height: height) }
    .buttonStyle(.plain)
    Button(
      intent: AnswerTodayDecisionIntent(
        generation: generation, decision: decision, accept: true)
    ) { WidgetAnswer(title: "Yes", color: Color(art: .ink), frame: frame, height: height) }
    .buttonStyle(.plain)
  }
}

/// One medium-widget row: the title opens its record; a check or Yes/No acts in place.
struct TodayRow: View {
  let item: TodayGlanceItem
  let generation: String
  let decision: TodayScheduleDecision?
  let showTitlesWhenLocked: Bool
  let frame: WidgetFrame
  var body: some View {
    HStack(alignment: .center, spacing: 9) {
      if item.action == "complete", item.kind == "task" || item.kind == "reminder" {
        Button(
          intent: CompleteTodayItemIntent(
            generation: generation, kind: item.kind, recordId: item.recordId)
        ) {
          WidgetCheck(color: Color(art: .ink), plain: frame.plain)
        }
        .buttonStyle(.plain)
        .accessibilityLabel("Check off \(item.title)")
      }
      Link(destination: todayLinkURL(item.path)) {
        WidgetRow(
          title: item.title, detail: item.context,
          titleIsPrivate: !showTitlesWhenLocked || item.workspace == "finances",
          detailIsPrivate: true, plain: frame.plain
        ) {
          EmptyView()
        } trailing: {
          EmptyView()
        }
      }
      if let decision {
        HStack(spacing: 4) {
          TodayAnswer(generation: generation, decision: decision, frame: frame, height: 28)
        }
        .frame(width: frame(84))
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
    .description("Your day in a sentence. Check things off without opening nohmi.")
    .supportedFamilies(.everySize)
    .contentMarginsDisabled()
  }
}

/// All of nohmi: how much waits in each workspace, read exactly as Today is.
struct WorkspacesWidget: Widget {
  let kind = "app.personal-os.mobile.workspaces"
  var body: some WidgetConfiguration {
    StaticConfiguration(kind: kind, provider: TodayProvider()) { WorkspacesView(entry: $0) }
      .configurationDisplayName("All of nohmi")
      .description("What is waiting in each workspace.")
      .supportedFamilies(.everySize)
      .contentMarginsDisabled()
  }
}

struct WorkspacesView: View {
  let entry: TodayEntry
  @Environment(\.widgetFamily) private var family
  var body: some View { WorkspacesHome(entry: entry, family: family).widgetURL(todayURL) }
}

struct WorkspacesHome: View {
  let entry: TodayEntry
  let family: WidgetFamily
  @Environment(\.redactionReasons) private var redaction
  private var message: String? {
    if let generation = entry.generation, generation != NohmiWidgetAPI.current?.generation {
      return "Open nohmi to refresh"
    }
    if case .ready = entry.state { return nil }
    return todayMessage(entry.state)
  }
  var body: some View {
    if message == nil, case .ready(let glance, let stale) = entry.state {
      let locked = redaction.contains(.privacy)
      if family.isOnLockScreen {
        WorkspacesLock(glance: glance, stale: stale, now: entry.date, family: family)
      } else {
        // Allowing titles on a locked iPhone never includes money, so there only counts show.
        WorkspacesContent(
          glance: glance, stale: stale, now: entry.date, family: family, showsWords: !locked,
          bars: locked ? [] : entry.bars, url: todayLinkURL)
      }
    } else {
      switch family {
      case .accessoryInline: Text(message ?? "")
      case .accessoryRectangular: WidgetLockRectangle(title: "nohmi", detail: message)
      case .accessoryCircular:
        WidgetLockCircle(
          marks: WidgetArt.Lock.sun(now: 12, bars: []), label: message ?? "", dim: true)
      default: WidgetPicture(story: .message(message ?? "", nil), family: family)
      }
    }
  }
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
      money: nil, handledCount: 12,
      sources: ["calendar", "tasks", "mail", "finances"].map {
        TodayGlanceSource(workspace: $0, coverage: "covered", checkedAt: nil)
      }, agentConnected: false,
      timeZone: TimeZone.current.identifier, generatedAt: iso.string(from: now),
      day: TodayGlanceDay(sentence: "Three meetings, then a free evening"))
  }
}
