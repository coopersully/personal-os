import SwiftUI
import WidgetKit

// The Mac side of the widgets shared with the iPhone that read their own page (HabitsWidget,
// NotesWidgets), and the Mac's "All of nohmi" and "Calendar next".

enum WidgetSource {
  /// The server and account signed in now.
  static var identity: String? { SharedSnapshotStore.read()?.identity }

  /// Habits follow the Tasks switch under Widgets in nohmi's settings.
  static var habitsClosed: WidgetReadFailure? {
    guard let snapshot = SharedSnapshotStore.read() else { return nil }
    guard let isOn = snapshot.tasksVisible else { return .needsSetup }
    return isOn ? nil : .turnedOff
  }

  /// The workspaces turned on for widgets in nohmi's settings. Decisions names no other.
  static var decisionsVisible: Set<String>? {
    Set(SharedSnapshotStore.read()?.visibleWorkspaces ?? [])
  }
  /// Until this build has published once, nohmi can't tell which ones those are.
  static var decisionsClosed: WidgetReadFailure? {
    guard let snapshot = SharedSnapshotStore.read() else { return nil }
    return snapshot.visibleWorkspaces == nil ? .needsSetup : nil
  }

  static func reader<Value: Codable>(
    _ name: String, closed: @escaping () -> WidgetReadFailure? = { nil },
    fetch: @escaping (String) async throws -> Value
  ) -> WidgetReader<Value> {
    WidgetReader(
      name: name, identity: { identity },
      cache: SharedSnapshotStore.container.map(WidgetAnswerCache.init), closed: closed, fetch: fetch)
  }

  /// One request as `rendered`. The Keychain token is per server, so the server confirms
  /// whose token it is before anything is read or changed.
  static func send(
    _ method: String, _ path: String, body: [String: Any]? = nil, as rendered: String
  ) async throws -> Data {
    guard let snapshot = SharedSnapshotStore.read(), snapshot.identity == rendered else {
      throw WidgetReadFailure.signedOut
    }
    let origin = try canonicalOrigin(snapshot.serverUrl)
    guard let group = SessionKeychain.accessGroup, !group.isEmpty,
      let token = try SessionKeychain.getCurrent(origin)
    else { throw WidgetReadFailure.needsSetup }
    let transport = WidgetTransport(account: snapshot.accountId)
    let me = try await transport.request(origin: origin, path: "/v1/me", token: token)
    guard mailSignedInAccountId(me) == snapshot.accountId, identity == rendered else {
      throw WidgetReadFailure.signedOut
    }
    do {
      let json = try await transport.request(
        origin: origin, path: path, token: token, method: method,
        body: try body.map { try JSONSerialization.data(withJSONObject: $0) })
      return try JSONSerialization.data(withJSONObject: json)
    } catch let refused as RefusedRequest where method == "GET" {
      throw refused.status == 403
        ? WidgetReadFailure.noAccess : refused.status == 404 ? .notFound : .unavailable
    }
  }

  static func url(_ place: WidgetPlace) -> URL {
    switch place {
    case .page(let path): return widgetRoute(path)
    case .habits: return widgetRoute("/tasks/habits")
    case .habit(let id): return widgetRoute("/task-habit?id=\(id)")
    case .notes: return widgetRoute("/notes")
    case .note(let id): return widgetRoute("/notes/page?id=\(id)")
    }
  }
}

// MARK: All of nohmi

/// The workspaces turned on for widgets in nohmi's settings; nothing more to choose here.
struct WorkspacesProvider: TimelineProvider {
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
    let dates = Set((s?.widgetDates(from: now) ?? [now]) + [now.addingTimeInterval(900)])
    completion(
      Timeline(
        entries: dates.sorted().map { CalendarNowEntry(date: $0, snapshot: s) },
        policy: .after(now.addingTimeInterval(900))))
  }
}
struct WorkspacesView: View {
  let entry: CalendarNowEntry
  @Environment(\.widgetFamily) private var family
  var body: some View {
    Group {
      if let s = entry.snapshot, let glance = s.briefing(at: entry.date) {
        WorkspacesContent(
          glance: glance, stale: s.glanceStale, now: entry.date, family: family,
          bars: s.calendarToday.map {
            CalendarStory(today: $0, moment: $0.at(entry.date), now: entry.date).bars
          } ?? [], url: s.briefingURL)
      } else {
        WidgetPicture(
          story: entry.snapshot == nil
            ? .message("Sign in to nohmi", "Then your workspaces show here.")
            : .message("Your day is on its way", "Open nohmi to load it."), family: family)
      }
    }.widgetURL(widgetRoute("/today"))
  }
}
struct WorkspacesWidget: Widget {
  var body: some WidgetConfiguration {
    StaticConfiguration(
      kind: "app.personal-os.desktop.workspaces", provider: WorkspacesProvider()
    ) { WorkspacesView(entry: $0) }
    .configurationDisplayName("All of nohmi")
    .description("What is waiting in each workspace.")
    .supportedFamilies(.everySize)
    .contentMarginsDisabled()
  }
}

// MARK: Calendar next

struct CalendarNextWidget: Widget {
  var body: some WidgetConfiguration {
    StaticConfiguration(
      kind: "app.personal-os.desktop.calendar-next", provider: CalendarNowProvider()
    ) { CalendarNowView(entry: $0, kind: .next) }
    .configurationDisplayName("Calendar next")
    .description("Your next event, on a picture of the hours ahead.")
    .supportedFamilies(.everySize)
    .contentMarginsDisabled()
  }
}

/// A bundle's body takes ten widgets, so these are grouped.
struct WorkspaceWidgetGroup: WidgetBundle {
  var body: some Widget {
    WorkspacesWidget()
    DecisionsWidget()
    CalendarNextWidget()
    HabitsWidget()
    RecentNotesWidget()
    OneNoteWidget()
  }
}
