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
    snapshot?.checklistIsStale(at: date) ?? true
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
    var dates = s?.widgetDates(from: now) ?? [now]
    dates.append(now.addingTimeInterval(900))
    if let s {
      dates += s.checklistRefreshDates(now: now, includeTasks: configuration.tasks)
    }
    return Timeline(
      entries: Set(dates).sorted().map {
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
      let message =
        response.statusCode == 401
        ? "Sign in to nohmi again" : "nohmi could not complete this item (\(response.statusCode))"
      throw RefusedRequest(status: response.statusCode, message: message)
        ?? NativeError.message(message) as Error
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
  @Parameter(title: "Version") var version: String?
  init() {}
  init(row: ChecklistRow, snapshot: NativeSnapshot) {
    self.itemID = row.item.id
    self.kind = row.kind
    self.server = snapshot.serverUrl
    self.account = snapshot.accountId
    self.version = row.item.completionVersion
  }
  func perform() async throws -> some IntentResult {
    guard let group = SessionKeychain.accessGroup, !group.isEmpty, !group.contains("$(") else {
      throw NativeError.message("Open nohmi to sign in. Widget completion requires shared Keychain access.")
    }
    let completion = ChecklistCompletion(
      origin: server, account: account, kind: kind, id: itemID, version: version ?? "")
    let transport = WidgetTransport(account: account)
    try await completion.run(
      snapshot: SharedSnapshotStore.read, credential: { try SessionKeychain.getCurrent(server) },
      request: { path, token, body in
        try await transport.request(
          origin: server, path: path, token: token, method: body == nil ? "GET" : "POST", body: body)
      },
      remove: { try SharedSnapshotStore.removeCompleted(completion) })
    return .result()
  }
}
/// Signed out, or nothing read yet.
private func signedOut(_ family: WidgetFamily) -> some View {
  WidgetPicture(
    story: .message("Sign in to nohmi", "Then your day shows here."), family: family)
}

/// One list, tasks and reminders together: today's first, then anything carried over. What was
/// finished isn't in the snapshot, so the arch holds only what is left.
struct WorkTodayView: View {
  let entry: TodayEntry
  @Environment(\.widgetFamily) private var family
  var body: some View {
    Group {
      if let s = entry.snapshot {
        let rows = s.todayChecklist(
          tasks: entry.configuration.tasks, reminders: entry.configuration.reminders,
          now: entry.date)
        let limit = family == .systemLarge ? 5 : 3
        TasksPicture(
          story: TasksStory(open: rows.count, finished: nil), family: family,
          rowCount: min(rows.count, limit), isFresh: !entry.stale,
          note: entry.stale ? "May be outdated" : nil
        ) { frame in
          if let next = rows.first {
            HStack(spacing: frame(7)) {
              check(next, s, color: .white, plain: true).scaleEffect(0.86)
              Text(next.item.title).font(.system(size: frame(13.5), weight: .semibold))
                .lineLimit(1)
            }
          }
        } rows: { frame in
          ForEach(Array(rows.prefix(limit))) { row in
            TaskLine(
              title: row.item.title, detail: row.late ? "Late" : nil,
              url: widgetRoute(row.kind == "task" ? "/tasks" : "/reminders"), plain: frame.plain
            ) {
              check(row, s, color: Color(hex: 0x7928ff), plain: frame.plain)
            }
            .frame(height: frame(family == .systemLarge ? 38 : 43))
          }
        }
      } else {
        signedOut(family)
      }
    }.widgetURL(widgetRoute("/today"))
  }
  private func check(_ row: ChecklistRow, _ snapshot: NativeSnapshot, color: Color, plain: Bool)
    -> some View
  {
    Button(intent: CompleteWorkIntent(row: row, snapshot: snapshot)) {
      WidgetCheck(color: color, plain: plain)
    }.buttonStyle(.plain).accessibilityLabel("Complete \(row.item.title)")
  }
}

/// The day in one sentence under its own sky, then what needs the person.
struct GlanceView: View {
  let entry: TodayEntry
  @Environment(\.widgetFamily) private var family
  private var large: Bool { family == .systemLarge }
  var body: some View {
    Group {
      if let s = entry.snapshot, let read = s.briefing(at: entry.date) {
        content(chosen(read), snapshot: s)
      } else if entry.snapshot != nil {
        WidgetPicture(
          story: .message("Your day is on its way", "Open nohmi to load it."), family: family)
      } else {
        signedOut(family)
      }
    }.widgetURL(widgetRoute("/today"))
  }

  @ViewBuilder private func content(_ glance: TodayGlance, snapshot s: NativeSnapshot) -> some View
  {
    let verdict = glance.effectiveVerdict(now: entry.date, hostStale: s.glanceStale)
    let headline = TodayHeadline.make(glance, verdict: verdict, now: entry.date)
    let story = TodayStory.story(
      headline, hour: TodayHeadline.hour(entry.date, timeZone: glance.timeZone), bars: bars(s))
    let rows = Array(glance.needsYou.prefix(large ? 5 : 3))
    let money = large && entry.configuration.finances ? glance.money : nil
    let hidden = verdict.kind.isSetupState ? 0 : verdict.count - rows.count
    if rows.isEmpty && money == nil {
      WidgetPicture(story: story, family: family)
    } else if large {
      let notes = (hidden > 0 ? 20.0 : 0) + (money == nil ? 0 : 20)
      let top = WidgetSheet.top(rows: rows.count, each: 37, extra: notes)
      WidgetPicture(story: story, family: family, artHeight: top + 12) { frame in
        WidgetFootSheet(frame: frame, top: top) {
          list(rows, s, frame)
          if hidden > 0 {
            Link(destination: widgetRoute("/today")) {
              footnote("\(hidden) more in nohmi", frame)
            }
          }
          if let money {
            Link(destination: s.briefingURL(money.path)) { footnote(money.text, frame) }
          }
        }
      }
    } else {
      WidgetPicture(story: story, family: family, wordsWidth: 147, artWidth: 152) { frame in
        WidgetSideSheet(frame: frame, left: 152) { list(rows, s, frame) }
      }
    }
  }

  private func list(_ rows: [TodayGlanceItem], _ s: NativeSnapshot, _ frame: WidgetFrame)
    -> some View
  {
    ForEach(rows) { row in
      Link(destination: s.briefingURL(row.path)) {
        WidgetRow(title: row.title, detail: row.context, plain: frame.plain) {
          Circle().fill(frame.plain ? .white : color(row)).frame(width: 8, height: 8)
        } trailing: {
          EmptyView()
        }
      }
      .frame(height: frame(large ? 37 : 45))
      .accessibilityElement(children: .combine)
    }
  }
  private func footnote(_ words: String, _ frame: WidgetFrame) -> some View {
    Text(words).font(.system(size: frame(12))).lineLimit(1)
      .foregroundStyle(frame.plain ? .white : WidgetSheet.quiet)
      .frame(maxWidth: .infinity, alignment: .leading).frame(height: frame(20))
  }

  /// This widget's own workspace choices narrow what the host already stored.
  private func chosen(_ read: TodayGlance) -> TodayGlance {
    let choice = entry.configuration
    let picked = [
      "tasks": choice.tasks, "reminders": choice.reminders, "calendar": choice.calendar,
      "finances": choice.finances,
    ].filter(\.value).keys
    var glance = read.filtered(workspaces: Array(picked))
    if choice.calendar { (glance.nextEvent, glance.eventsLeft) = (read.nextEvent, read.eventsLeft) }
    return glance
  }
  private func bars(_ s: NativeSnapshot) -> [WidgetArt.Bar] {
    guard entry.configuration.calendar, let today = s.calendarToday else { return [] }
    return CalendarStory(today: today, moment: today.at(entry.date), now: entry.date).bars
  }
  private func color(_ item: TodayGlanceItem) -> Color {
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
      "Check off today’s tasks and reminders, including unfinished work from earlier days."
    ).supportedFamilies([.systemSmall, .systemMedium, .systemLarge])
    .contentMarginsDisabled()
  }
}
struct GlanceWidget: Widget {
  var body: some WidgetConfiguration {
    AppIntentConfiguration(
      kind: "app.personal-os.desktop.glance", intent: WorkspaceConfiguration.self,
      provider: TodayProvider()
    ) { GlanceView(entry: $0) }.configurationDisplayName("Today at a Glance").description(
      "Your day in a sentence, then what needs you."
    ).supportedFamilies([.systemMedium, .systemLarge])
    .contentMarginsDisabled()
  }
}
struct CalendarNowEntry: TimelineEntry {
  let date: Date
  let snapshot: NativeSnapshot?
  var stale: Bool {
    guard let snapshot, let today = snapshot.calendarToday,
      let checked = parseDate(today.generatedAt), let refreshed = parseDate(snapshot.generatedAt)
    else { return true }
    return snapshot.stale || date.timeIntervalSince(min(checked, refreshed)) >= 900
      || !snapshot.calendar.isDate(checked, inSameDayAs: date)
  }
}
struct CalendarNowProvider: TimelineProvider {
  func placeholder(in context: Context) -> CalendarNowEntry {
    CalendarNowEntry(date: Date(), snapshot: nil)
  }
  func getSnapshot(in context: Context, completion: @escaping (CalendarNowEntry) -> Void) {
    completion(CalendarNowEntry(date: Date(), snapshot: SharedSnapshotStore.read()))
  }
  func getTimeline(in context: Context, completion: @escaping (Timeline<CalendarNowEntry>) -> Void)
  {
    let now = Date()
    let s = SharedSnapshotStore.read()
    let dates = s?.calendarWidgetDates(from: now) ?? [now]
    completion(
      Timeline(
        entries: dates.map {
          CalendarNowEntry(date: $0, snapshot: s)
        }, policy: .after(now.addingTimeInterval(900))))
  }
}
struct CalendarNowView: View {
  let entry: CalendarNowEntry
  @Environment(\.widgetFamily) private var family
  var body: some View {
    Group {
      if let s = entry.snapshot {
        if let today = s.calendarToday {
          let moment = today.at(entry.date, stale: entry.stale)
          CalendarPicture(
            story: CalendarStory(
              today: today, moment: moment, now: entry.date, stale: entry.stale, countsDown: false
            ).story(medium: family == .systemMedium),
            family: family,
            join: secureJoinURL((moment.next ?? moment.current)?.joinUrl).map {
              widgetMeetingRoute($0, snapshot: s)
            })
        } else {
          WidgetPicture(
            story: .message("nohmi can\u{2019}t read your calendar", "Open nohmi to check it."),
            family: family)
        }
      } else {
        signedOut(family)
      }
    }.widgetURL(widgetRoute("/calendar"))
  }
}
struct CalendarNowWidget: Widget {
  var body: some WidgetConfiguration {
    StaticConfiguration(kind: "app.personal-os.desktop.calendar", provider: CalendarNowProvider()) {
      CalendarNowView(entry: $0)
    }.configurationDisplayName("Calendar now").description(
      "Your next event, free time and the rest of today."
    ).supportedFamilies([.systemSmall, .systemMedium])
    .contentMarginsDisabled()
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
    // A bundle's body takes ten widgets, so Finances' five are grouped.
    FinanceWidgetGroup().body
  }
}

struct FinanceWidgetGroup: WidgetBundle {
  var body: some Widget {
    FinanceVerdictWidget()
    FinanceLeftToSpendWidget()
    FinanceNextBillWidget()
    FinanceGoalWidget()
    FinanceNeedsYouWidget()
  }
}
