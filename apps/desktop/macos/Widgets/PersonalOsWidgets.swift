import AppIntents
import Foundation
import SwiftUI
import WidgetKit

struct WorkspaceConfiguration: WidgetConfigurationIntent {
  static var title: LocalizedStringResource = "Today workspaces"
  static var description = IntentDescription(
    "Choose the workspaces shown by this widget. Enable private finance summaries in nohmi Desktop settings first."
  )
  @Parameter(title: "Tasks", default: true) var tasks: Bool
  @Parameter(title: "Reminders", default: true) var reminders: Bool
  @Parameter(title: "Calendar", default: true) var calendar: Bool
  @Parameter(title: "Finances", default: false) var finances: Bool
}
struct TodayEntry: TimelineEntry {
  let date: Date
  let snapshot: NativeSnapshot?
  let configuration: WorkspaceConfiguration
  var stale: Bool {
    snapshot?.stale != false
      || date.timeIntervalSince(parseDate(snapshot?.generatedAt) ?? .distantPast) > 900
  }
}
struct TodayProvider: AppIntentTimelineProvider {
  func placeholder(in context: Context) -> TodayEntry {
    TodayEntry(date: Date(), snapshot: nil, configuration: WorkspaceConfiguration())
  }
  func snapshot(for configuration: WorkspaceConfiguration, in context: Context) async -> TodayEntry
  { TodayEntry(date: Date(), snapshot: SharedSnapshotStore.read(), configuration: configuration) }
  func timeline(for configuration: WorkspaceConfiguration, in context: Context) async -> Timeline<
    TodayEntry
  > {
    let now = Date()
    let s = SharedSnapshotStore.read()
    var dates = [now, now.addingTimeInterval(900)]
    if let s {
      if let midnight = s.calendar.date(
        byAdding: .day, value: 1, to: s.calendar.startOfDay(for: now))
      {
        dates.append(midnight)
      }
      dates += s.events.flatMap {
        [parseDate($0.startsAt), parseDate($0.endsAt)].compactMap { $0 }
      }.filter { $0 > now && $0 < now.addingTimeInterval(86400) }
    }
    return Timeline(
      entries: Array(Set(dates)).sorted().prefix(24).map {
        TodayEntry(date: $0, snapshot: s, configuration: configuration)
      }, policy: .after(now.addingTimeInterval(900)))
  }
}
func widgetRoute(_ path: String) -> URL {
  var c = URLComponents()
  c.scheme = "nohmi"
  c.host = "open"
  c.queryItems = [URLQueryItem(name: "path", value: path)]
  return c.url!
}

func widgetMeetingRoute(_ url: URL, snapshot: NativeSnapshot) -> URL {
  var c = URLComponents()
  c.scheme = "nohmi"
  c.host = "join"
  c.queryItems = [
    URLQueryItem(name: "url", value: url.absoluteString),
    URLQueryItem(name: "serverUrl", value: snapshot.serverUrl),
    URLQueryItem(name: "accountId", value: snapshot.accountId),
  ]
  return c.url!
}

// Redirects are rejected before the session Authorization header can reach another origin.
final class WidgetTransport: NSObject, URLSessionTaskDelegate {
  let account: String
  init(account: String) { self.account = account }
  func urlSession(
    _ session: URLSession, task: URLSessionTask,
    willPerformHTTPRedirection response: HTTPURLResponse, newRequest request: URLRequest,
    completionHandler: @escaping (URLRequest?) -> Void
  ) { completionHandler(nil) }
  func request(
    origin: String, path: String, token: String, method: String = "GET", body: Data? = nil
  ) async throws -> [String: Any] {
    guard let url = URL(string: origin + path) else {
      throw NativeError.message("Invalid nohmi server")
    }
    var request = URLRequest(url: url)
    request.httpMethod = method
    request.timeoutInterval = 15
    request.setValue("Session \(token)", forHTTPHeaderField: "Authorization")
    request.setValue("application/json", forHTTPHeaderField: "Accept")
    if let body {
      request.setValue("application/json", forHTTPHeaderField: "Content-Type")
      request.httpBody = body
    } else if method == "POST" {
      request.setValue("application/json", forHTTPHeaderField: "Content-Type")
      request.httpBody = Data("{\"completed\":true}".utf8)
    }
    let configuration = URLSessionConfiguration.ephemeral
    configuration.httpCookieStorage = nil
    configuration.urlCache = nil
    configuration.timeoutIntervalForResource = 20
    let session = URLSession(configuration: configuration, delegate: self, delegateQueue: nil)
    defer { session.invalidateAndCancel() }
    let (data, response) = try await session.data(for: request)
    guard let response = response as? HTTPURLResponse else {
      throw NativeError.message("nohmi did not respond")
    }
    guard (200..<300).contains(response.statusCode) else {
      if response.statusCode == 401 {
        try SharedSnapshotStore.invalidateRevokedSession(
          server: origin, account: account, rejectedToken: token)
      }
      throw NativeError.message(
        response.statusCode == 401
          ? "Sign in to nohmi again" : "nohmi could not complete this item (\(response.statusCode))"
      )
    }
    guard data.count <= 1024 * 1024,
      let json = try JSONSerialization.jsonObject(with: data) as? [String: Any]
    else { throw NativeError.message("Unexpected nohmi response") }
    return json
  }
}
struct CompleteWorkIntent: AppIntent {
  static var title: LocalizedStringResource = "Complete nohmi item"
  static var description = IntentDescription(
    "Complete the selected task or reminder in your signed-in nohmi account.")
  static var openAppWhenRun = false
  @Parameter(title: "Item") var itemID: String
  @Parameter(title: "Kind") var kind: String
  @Parameter(title: "Server") var server: String
  @Parameter(title: "Account") var account: String
  init() {}
  init(itemID: String, kind: String, snapshot: NativeSnapshot) {
    self.itemID = itemID
    self.kind = kind
    self.server = snapshot.serverUrl
    self.account = snapshot.accountId
  }
  func perform() async throws -> some IntentResult {
    guard ["task", "reminder"].contains(kind),
      itemID.range(of: "^[A-Za-z0-9_-]+$", options: .regularExpression) != nil
    else { throw NativeError.message("Invalid nohmi item") }
    let origin = try canonicalOrigin(server)
    guard let s = SharedSnapshotStore.read(), s.serverUrl == origin, s.accountId == account else {
      throw NativeError.message("This widget belongs to a previous sign-in. Open nohmi to refresh.")
    }
    guard let group = SessionKeychain.accessGroup, !group.isEmpty,
      let token = try SessionKeychain.getCurrent(origin)
    else {
      throw NativeError.message(
        "Open nohmi to sign in. Widget completion requires provisioned shared Keychain access.")
    }
    let transport = WidgetTransport(account: account)
    let me = try await transport.request(origin: origin, path: "/v1/me", token: token)
    guard let user = me["user"] as? [String: Any], user["id"] as? String == account else {
      throw NativeError.message("Your nohmi account changed. Open nohmi to refresh.")
    }
    let collection = kind == "task" ? "tasks" : "reminders"
    let existing = try await transport.request(
      origin: origin, path: "/v1/\(collection)/\(itemID)", token: token)
    guard let raw = existing[kind],
      let current = try? JSONDecoder().decode(
        WorkItem.self, from: JSONSerialization.data(withJSONObject: raw)), current.id == itemID,
      current.active
    else {
      throw NativeError.message(
        "This item is no longer available to complete. Open nohmi to refresh.")
    }
    guard SharedSnapshotStore.read()?.identity == s.identity else {
      throw NativeError.message("Your nohmi account changed")
    }
    let result = try await transport.request(
      origin: origin, path: "/v1/\(collection)/\(itemID)/complete", token: token, method: "POST")
    guard let completed = result[kind] as? [String: Any], completed["id"] as? String == itemID,
      completed["completedAt"] is String || completed["status"] as? String == "completed"
    else { throw NativeError.message("nohmi did not confirm completion") }
    try SharedSnapshotStore.removeCompleted(id: itemID, kind: kind, identity: s.identity)
    return .result()
  }
}
struct WidgetWorkRow: View {
  let item: WorkItem
  let kind: String
  let snapshot: NativeSnapshot
  var body: some View {
    HStack(spacing: 8) {
      Button(intent: CompleteWorkIntent(itemID: item.id, kind: kind, snapshot: snapshot)) {
        Image(systemName: "circle").font(.title3).foregroundStyle(DesignTokens.TaskRow.statusOpen)
      }.buttonStyle(.plain).accessibilityLabel("Complete \(item.title)")
      Link(destination: widgetRoute(kind == "task" ? "/tasks" : "/reminders")) {
        Text(item.title).font(.callout).lineLimit(1).frame(maxWidth: .infinity, alignment: .leading)
      }
    }
  }
}
struct WorkTodayView: View {
  let entry: TodayEntry
  @Environment(\.widgetFamily) private var family
  var body: some View {
    VStack(alignment: .leading, spacing: 8) {
      if let s = entry.snapshot {
        let tasks = entry.configuration.tasks ? s.dueToday(s.tasks, now: entry.date) : []
        let reminders =
          entry.configuration.reminders ? s.dueToday(s.reminders, now: entry.date) : []
        let overdueTasks = entry.configuration.tasks ? s.overdue(s.tasks, now: entry.date) : []
        let overdueReminders =
          entry.configuration.reminders ? s.overdue(s.reminders, now: entry.date) : []
        HStack {
          Text("Today").font(.headline).foregroundStyle(DesignTokens.Role.workspaceTasks)
          Spacer()
          Text("\(tasks.count + reminders.count)").font(.title2.bold())
            .foregroundStyle(DesignTokens.Role.workspaceTasks)
        }
        let limit = family == .systemSmall ? 2 : (family == .systemMedium ? 3 : 7)
        ForEach(Array(tasks.prefix(limit))) { WidgetWorkRow(item: $0, kind: "task", snapshot: s) }
        ForEach(Array(reminders.prefix(max(0, limit - tasks.count)))) {
          WidgetWorkRow(item: $0, kind: "reminder", snapshot: s)
        }
        if tasks.isEmpty && reminders.isEmpty {
          Text("Nothing due today").font(.callout).foregroundStyle(.secondary)
        }
        if !overdueTasks.isEmpty || !overdueReminders.isEmpty {
          Text("\(overdueTasks.count + overdueReminders.count) earlier overdue").font(.caption)
            .foregroundStyle(DesignTokens.TaskRow.statusOverdue)
        }
        if family == .systemLarge {
          ForEach(Array(overdueTasks.prefix(2))) {
            WidgetWorkRow(item: $0, kind: "task", snapshot: s)
          }
          ForEach(Array(overdueReminders.prefix(max(0, 2 - overdueTasks.count)))) {
            WidgetWorkRow(item: $0, kind: "reminder", snapshot: s)
          }
        }
        Spacer(minLength: 0)
        freshness
      } else {
        empty
      }
    }.containerBackground(.background, for: .widget).widgetURL(widgetRoute("/today"))
  }
  var freshness: some View {
    Link(destination: widgetRoute("/today")) {
      Text(
        entry.stale
          ? "May be outdated · Open nohmi"
          : "Updated \((parseDate(entry.snapshot?.generatedAt) ?? entry.date).formatted(date: .omitted, time: .shortened))"
      ).font(.caption2).foregroundStyle(.secondary)
    }
  }
  var empty: some View {
    VStack(alignment: .leading, spacing: 8) {
      Text("nohmi Today").font(.headline)
      Text("Sign in to see your day").font(.callout).foregroundStyle(.secondary)
      Link("Open nohmi", destination: widgetRoute("/today"))
    }
  }
}
/// Verdict first: the one line, then what needs you, the next event and what is behind.
struct GlanceView: View {
  let entry: TodayEntry
  @Environment(\.widgetFamily) private var family
  var body: some View {
    VStack(alignment: .leading, spacing: family == .systemLarge ? 8 : 5) {
      if let s = entry.snapshot, let glance = s.glance {
        let verdict = glance.effectiveVerdict(now: entry.date, hostStale: s.glanceStale)
        Text(TodayGlanceText.verdictLine(verdict, timeZone: glance.timeZone, now: entry.date))
          .font(.headline).lineLimit(1).foregroundStyle(DesignTokens.Role.workspaceToday)
        let rows = glance.needsYou.filter { shows($0) }
        let event = upcoming(glance)
        let limit = family == .systemLarge ? 5 : (event == nil ? 3 : 2)
        ForEach(Array(rows.prefix(limit))) { GlanceRow(item: $0, large: family == .systemLarge) }
        let hidden = verdict.count - min(rows.count, limit)
        if !verdict.kind.isSetupState, hidden > 0 {
          Link("\(hidden) more in nohmi", destination: widgetRoute("/today")).font(.caption)
            .foregroundStyle(.secondary)
        }
        if verdict.kind.isSetupState {
          Link("Open nohmi", destination: widgetRoute("/today")).font(.callout)
        }
        if let event {
          Link(destination: widgetRoute(event.path)) {
            HStack(spacing: 6) {
              RoundedRectangle(cornerRadius: 2).fill(DesignTokens.Role.workspaceCalendar)
                .frame(width: 3, height: 26)
              VStack(alignment: .leading, spacing: 1) {
                Text(event.title).font(.callout.weight(.medium)).lineLimit(1)
                Text(TodayGlanceText.nextEventWhen(event, timeZone: glance.timeZone))
                  .font(.caption).foregroundStyle(.secondary)
              }
            }
          }
        }
        if family == .systemLarge, entry.configuration.finances, let money = glance.money {
          Link(money.text, destination: widgetRoute(money.path)).font(.caption).lineLimit(1)
        }
        Spacer(minLength: 0)
        Link(destination: widgetRoute("/today")) {
          Text(
            TodayGlanceText.coverageHint(glance, effective: verdict)
              ?? "Updated \(TodayGlanceText.time(glance.generatedAt, timeZone: glance.timeZone) ?? "")"
          ).font(.caption2).foregroundStyle(.secondary).lineLimit(1)
        }
      } else if entry.snapshot != nil {
        Text("Today").font(.headline).foregroundStyle(DesignTokens.Role.workspaceToday)
        Text("Open nohmi to load your briefing").font(.callout).foregroundStyle(.secondary)
        Spacer(minLength: 0)
        WorkTodayView(entry: entry).freshness
      } else {
        Text("Today").font(.headline).foregroundStyle(DesignTokens.Role.workspaceToday)
        Text("Sign in to see your day").foregroundStyle(.secondary)
        Link("Open nohmi", destination: widgetRoute("/today"))
      }
    }.containerBackground(.background, for: .widget).widgetURL(widgetRoute("/today"))
  }
  private func upcoming(_ glance: TodayGlance) -> TodayGlanceNextEvent? {
    guard entry.configuration.calendar, let event = glance.nextEvent,
      (parseDate(event.endsAt) ?? .distantFuture) > entry.date
    else { return nil }
    return event
  }
  /// This widget's own workspace choices narrow what the host already stored.
  private func shows(_ item: TodayGlanceItem) -> Bool {
    switch TodayGlance.privacyWorkspace(kind: item.kind, workspace: item.workspace) {
    case "tasks": return entry.configuration.tasks
    case "reminders": return entry.configuration.reminders
    case "calendar": return entry.configuration.calendar
    case "finances": return entry.configuration.finances
    default: return true
    }
  }
}
struct GlanceRow: View {
  let item: TodayGlanceItem
  let large: Bool
  var body: some View {
    Link(destination: widgetRoute(item.path)) {
      HStack(alignment: .firstTextBaseline, spacing: 6) {
        Circle().fill(color).frame(width: 6, height: 6)
        if large {
          VStack(alignment: .leading, spacing: 1) {
            Text(item.title).font(.callout).lineLimit(1)
            if let context = item.context, !context.isEmpty {
              Text(context).font(.caption).foregroundStyle(.secondary).lineLimit(1)
            }
          }
        } else {
          Text(item.title).font(.callout).lineLimit(1)
          if let context = item.context, !context.isEmpty {
            Text(context).font(.caption).foregroundStyle(.secondary).lineLimit(1)
              .layoutPriority(-1)
          }
        }
        Spacer(minLength: 0)
      }
    }.accessibilityLabel([item.title, item.context].compactMap { $0 }.joined(separator: ", "))
  }
  private var color: Color {
    if item.urgency == "overdue" { return DesignTokens.TaskRow.statusOverdue }
    switch item.workspace {
    case "calendar": return DesignTokens.Role.workspaceCalendar
    case "mail": return DesignTokens.Role.workspaceMail
    case "finances": return DesignTokens.Role.workspaceFinances
    default: return DesignTokens.Role.workspaceTasks
    }
  }
}
struct TasksWidget: Widget {
  var body: some WidgetConfiguration {
    AppIntentConfiguration(
      kind: "app.personal-os.desktop.tasks", intent: WorkspaceConfiguration.self,
      provider: TodayProvider()
    ) { WorkTodayView(entry: $0) }.configurationDisplayName("Tasks & Reminders Today").description(
      "Due today and earlier overdue work, with authenticated completion."
    ).supportedFamilies([.systemSmall, .systemMedium, .systemLarge])
  }
}
struct GlanceWidget: Widget {
  var body: some WidgetConfiguration {
    AppIntentConfiguration(
      kind: "app.personal-os.desktop.glance", intent: WorkspaceConfiguration.self,
      provider: TodayProvider()
    ) { GlanceView(entry: $0) }.configurationDisplayName("Today at a Glance").description(
      "Your briefing: what needs you, your next event and what nohmi last checked."
    ).supportedFamilies([.systemMedium, .systemLarge])
  }
}
struct CalendarNowEntry: TimelineEntry {
  let date: Date
  let snapshot: NativeSnapshot?
  var stale: Bool {
    snapshot?.stale != false
      || date.timeIntervalSince(parseDate(snapshot?.generatedAt) ?? .distantPast) > 900
  }
}
struct CalendarNowProvider: TimelineProvider {
  func placeholder(in context: Context) -> CalendarNowEntry {
    CalendarNowEntry(date: Date(), snapshot: nil)
  }
  func getSnapshot(in context: Context, completion: @escaping (CalendarNowEntry) -> Void) {
    completion(CalendarNowEntry(date: Date(), snapshot: SharedSnapshotStore.read()))
  }
  // One entry per event boundary for the rest of today; countdowns tick between them.
  func getTimeline(in context: Context, completion: @escaping (Timeline<CalendarNowEntry>) -> Void)
  {
    let now = Date()
    let s = SharedSnapshotStore.read()
    var dates = [now]
    if let s {
      let midnight =
        s.calendar.date(byAdding: .day, value: 1, to: s.calendar.startOfDay(for: now))
        ?? now.addingTimeInterval(86400)
      dates += (s.calendarToday?.boundaries(after: now) ?? []).filter { $0 < midnight }
      dates.append(midnight)
    }
    completion(
      Timeline(
        entries: Array(Set(dates)).sorted().prefix(60).map {
          CalendarNowEntry(date: $0, snapshot: s)
        }, policy: .after(now.addingTimeInterval(900))))
  }
}
struct CalendarNowView: View {
  let entry: CalendarNowEntry
  @Environment(\.widgetFamily) private var family
  private func time(_ raw: String) -> String {
    parseDate(raw)?.formatted(date: .omitted, time: .shortened) ?? ""
  }
  var body: some View {
    VStack(alignment: .leading, spacing: 6) {
      if let s = entry.snapshot {
        if let today = s.calendarToday {
          content(today.at(entry.date), snapshot: s)
        } else {
          Text("calendar").font(.caption.weight(.semibold))
            .foregroundStyle(DesignTokens.Role.workspaceCalendar)
          Text("can't read your calendar").font(.callout).foregroundStyle(.secondary)
          Spacer(minLength: 0)
          Link("open nohmi", destination: widgetRoute("/calendar")).font(.caption)
        }
      } else {
        Text("calendar").font(.caption.weight(.semibold))
          .foregroundStyle(DesignTokens.Role.workspaceCalendar)
        Text("Sign in to see your day").font(.callout).foregroundStyle(.secondary)
        Spacer(minLength: 0)
        Link("open nohmi", destination: widgetRoute("/calendar")).font(.caption)
      }
    }.frame(maxWidth: .infinity, maxHeight: .infinity, alignment: .topLeading)
      .containerBackground(.background, for: .widget).widgetURL(widgetRoute("/calendar"))
  }
  @ViewBuilder func content(_ m: CalendarNow.Moment, snapshot s: NativeSnapshot) -> some View {
    if let next = m.next {
      headline(next, label: "next", snapshot: s)
    } else if let current = m.current {
      headline(current, label: "now", snapshot: s)
    } else {
      Text("calendar").font(.caption.weight(.semibold))
        .foregroundStyle(DesignTokens.Role.workspaceCalendar)
      Text("nothing left today").font(.callout).foregroundStyle(.secondary)
    }
    if family == .systemMedium {
      ForEach(Array(m.rows.prefix(m.flag == nil ? 3 : 2))) { row in
        switch row {
        case .event(let e):
          HStack(spacing: 6) {
            Text(time(e.startsAt)).font(.caption.monospacedDigit()).foregroundStyle(.secondary)
              .frame(width: 58, alignment: .leading)
            Text(e.title).font(.caption).lineLimit(1)
          }
        case .free(let until, let minutes):
          Text(
            "\(durationText(minutes: minutes)) free until \(until.formatted(date: .omitted, time: .shortened))"
          ).font(.caption).foregroundStyle(.secondary).lineLimit(1)
        }
      }
    }
    Spacer(minLength: 0)
    if family == .systemMedium, let flag = m.flag {
      switch flag {
      case .noMealRoom(let meal):
        Text("no room for \(meal)").font(.caption2.weight(.medium))
          .foregroundStyle(DesignTokens.TaskRow.statusOverdue)
      case .noBreak(let minutes, let until):
        Text(
          "\(durationText(minutes: minutes)) with no break, until \(until.formatted(date: .omitted, time: .shortened))"
        ).font(.caption2.weight(.medium)).foregroundStyle(DesignTokens.TaskRow.statusOverdue)
          .lineLimit(1)
      }
    }
    if entry.stale {
      Text("may be outdated").font(.caption2).foregroundStyle(.secondary)
    }
  }
  @ViewBuilder func headline(_ e: CalendarNow.Event, label: String, snapshot s: NativeSnapshot)
    -> some View
  {
    let start = e.start ?? entry.date
    let end = e.end ?? entry.date
    HStack(alignment: .firstTextBaseline) {
      Text(label).font(.caption.weight(.semibold))
        .foregroundStyle(DesignTokens.Role.workspaceCalendar)
      Spacer(minLength: 4)
      // A system timer keeps counting without a timeline refresh.
      Group {
        if label == "next" {
          Text("in ") + Text(timerInterval: entry.date...max(start, entry.date), countsDown: true)
        } else {
          Text("ends in ")
            + Text(timerInterval: entry.date...max(end, entry.date), countsDown: true)
        }
      }.font(.caption.monospacedDigit()).foregroundStyle(.secondary).lineLimit(1)
    }
    Text(e.title).font(.headline).lineLimit(family == .systemSmall ? 2 : 1)
    HStack(spacing: 8) {
      Text("\(time(e.startsAt)) – \(time(e.endsAt))").font(.caption).foregroundStyle(.secondary)
      if let url = secureJoinURL(e.joinUrl) {
        Link(destination: widgetMeetingRoute(url, snapshot: s)) {
          Text("join").font(.caption.weight(.semibold))
            .foregroundStyle(DesignTokens.Role.workspaceCalendar)
        }
      }
    }
  }
}
struct CalendarNowWidget: Widget {
  var body: some WidgetConfiguration {
    StaticConfiguration(kind: "app.personal-os.desktop.calendar", provider: CalendarNowProvider()) {
      CalendarNowView(entry: $0)
    }.configurationDisplayName("Calendar now").description(
      "Your next event, free time and the rest of today."
    ).supportedFamilies([.systemSmall, .systemMedium])
  }
}
@main struct PersonalOsWidgets: WidgetBundle {
  var body: some Widget {
    TasksWidget()
    GlanceWidget()
    CalendarNowWidget()
    MailNeedsYouWidget()
    MailNewSenderWidget()
    MailWaitingOnWidget()
    FinanceVerdictWidget()
    FinanceLeftToSpendWidget()
  }
}
