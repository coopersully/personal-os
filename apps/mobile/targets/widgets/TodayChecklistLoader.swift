import Foundation

// Reads and checks off the day's tasks and reminders for the "today" widget with the session the
// app shares (MailWidgetSession). When the token cannot be read — the iPhone is locked — or the
// request fails, the widget shows this person's last snapshot instead of an error.

enum TodayChecklistLoader {
  enum Failure: Error {
    case signedOut
    /// Locked with nothing cached yet.
    case locked
    case unavailable
  }
  struct Result {
    var snapshot: TodayChecklistSnapshot
    /// True when this is the last snapshot because a fresh one could not be read.
    var stale: Bool
    /// False while the session token cannot be read (the iPhone is locked), so a check-off
    /// could not reach nohmi and the widget shows the list without its circles.
    var canCheckOff = true
  }

  static var cache: TodayChecklistCache? {
    MailWidgetSession.appGroup
      .flatMap { FileManager.default.containerURL(forSecurityApplicationGroupIdentifier: $0) }
      .map(TodayChecklistCache.init)
  }

  static func load(now: Date = Date()) async throws -> Result {
    guard let identity = MailWidgetSession.identity else {
      // Signed out: forget what the last person's widget showed.
      cache?.clear()
      throw Failure.signedOut
    }
    let cached = cache?.read(identity: identity)
    let credentials: MailWidgetSession.Credentials
    switch MailWidgetSession.read() {
    case .signedIn(let value): credentials = value
    case .signedOut: throw Failure.signedOut
    case .locked:
      if let cached { return Result(snapshot: cached, stale: true, canCheckOff: false) }
      throw Failure.locked
    case .unavailable:
      if let cached { return Result(snapshot: cached, stale: true, canCheckOff: false) }
      throw Failure.unavailable
    }
    do {
      let snapshot = try await fetch(credentials, now: now)
      // A sign-out or switch while the request ran must not publish this snapshot.
      guard MailWidgetSession.identity == identity else { throw Failure.signedOut }
      try? cache?.write(snapshot, identity: identity)
      return Result(snapshot: snapshot, stale: false)
    } catch Failure.signedOut {
      throw Failure.signedOut
    } catch {
      if let cached { return Result(snapshot: cached, stale: true) }
      throw Failure.unavailable
    }
  }

  /// Checks one item off through the API, then drops it from the cached snapshot so the widget
  /// redraws without it before the next read.
  static func complete(id: String, kind: TodayChecklistItem.Kind) async throws {
    guard let identity = MailWidgetSession.identity,
      case .signedIn(let credentials) = MailWidgetSession.read()
    else { throw NativeError.message("Open nohmi to check this off.") }
    let collection = kind == .task ? "tasks" : "reminders"
    var segment = CharacterSet.urlPathAllowed
    segment.remove("/")
    guard
      let encoded = id.addingPercentEncoding(withAllowedCharacters: segment),
      let url = URL(string: "\(credentials.origin)/v1/\(collection)/\(encoded)/complete")
    else { throw NativeError.message("Invalid nohmi server") }
    var request = URLRequest(url: url)
    request.httpMethod = "POST"
    request.httpBody = Data((kind == .task ? "{}" : "{\"completed\":true}").utf8)
    request.setValue("application/json", forHTTPHeaderField: "Content-Type")
    let (_, response) = try await send(request, credentials)
    // Gone already (completed or removed elsewhere): the checklist should drop it too.
    guard (200..<300).contains(response.statusCode) || response.statusCode == 404 else {
      throw NativeError.message("nohmi could not check this off (\(response.statusCode))")
    }
    guard MailWidgetSession.identity == identity, let cache,
      let snapshot = cache.read(identity: identity)
    else { return }
    try? cache.write(snapshot.removing(id: id, kind: kind), identity: identity)
  }

  private struct Page: Decodable {
    var items: [Item]
    var nextCursor: String?
    struct Item: Decodable {
      var id: String
      var title: String
      var dueAt: String?
    }
  }

  private static func fetch(_ credentials: MailWidgetSession.Credentials, now: Date) async throws
    -> TodayChecklistSnapshot
  {
    let calendar = Calendar.current
    guard
      let until = calendar.date(
        byAdding: .day, value: TodayChecklistSnapshot.lookaheadDays + 1,
        to: calendar.startOfDay(for: now))
    else { throw NativeError.message("Invalid date") }
    let dueBefore = ISO8601DateFormatter().string(from: until.addingTimeInterval(-1))
    async let tasks = list(
      credentials, path: "/v1/tasks", kind: .task,
      query: [URLQueryItem(name: "lifecycle", value: "open")], dueBefore: dueBefore)
    async let reminders = list(
      credentials, path: "/v1/reminders", kind: .reminder,
      query: [URLQueryItem(name: "completed", value: "false")], dueBefore: dueBefore)
    return TodayChecklistSnapshot(
      version: TodayChecklistSnapshot.supportedVersion,
      generatedAt: ISO8601DateFormatter().string(from: now),
      items: try await tasks + reminders)
  }

  /// Every open item due before `dueBefore`, a few pages at most.
  private static func list(
    _ credentials: MailWidgetSession.Credentials, path: String, kind: TodayChecklistItem.Kind,
    query: [URLQueryItem], dueBefore: String
  ) async throws -> [TodayChecklistItem] {
    var items: [TodayChecklistItem] = []
    var cursor: String?
    for _ in 0..<5 {
      guard var c = URLComponents(string: credentials.origin + path) else {
        throw NativeError.message("Invalid nohmi server")
      }
      c.queryItems =
        query + [
          URLQueryItem(name: "dueBefore", value: dueBefore),
          URLQueryItem(name: "limit", value: "100"),
        ] + (cursor.map { [URLQueryItem(name: "cursor", value: $0)] } ?? [])
      guard let url = c.url else { throw NativeError.message("Invalid nohmi server") }
      let (data, response) = try await send(URLRequest(url: url), credentials)
      guard (200..<300).contains(response.statusCode), data.count <= 2 * 1024 * 1024 else {
        throw NativeError.message("nohmi could not read the day (\(response.statusCode))")
      }
      let page = try JSONDecoder().decode(Page.self, from: data)
      items += page.items.map {
        TodayChecklistItem(id: $0.id, kind: kind, title: $0.title, dueAt: $0.dueAt)
      }
      guard let next = page.nextCursor else { break }
      cursor = next
    }
    return items
  }

  private static func send(_ base: URLRequest, _ credentials: MailWidgetSession.Credentials)
    async throws -> (Data, HTTPURLResponse)
  {
    var request = base
    request.timeoutInterval = 15
    request.setValue("Session \(credentials.token)", forHTTPHeaderField: "Authorization")
    request.setValue("application/json", forHTTPHeaderField: "Accept")
    let configuration = URLSessionConfiguration.ephemeral
    configuration.httpCookieStorage = nil
    configuration.urlCache = nil
    configuration.timeoutIntervalForResource = 20
    let session = URLSession(
      configuration: configuration, delegate: RefuseChecklistRedirects(), delegateQueue: nil)
    defer { session.invalidateAndCancel() }
    let (data, response) = try await session.data(for: request)
    guard let response = response as? HTTPURLResponse else {
      throw NativeError.message("nohmi did not respond")
    }
    if response.statusCode == 401 { throw Failure.signedOut }
    return (data, response)
  }
}

/// The session's Authorization header never follows a redirect to another origin.
private final class RefuseChecklistRedirects: NSObject, URLSessionTaskDelegate {
  func urlSession(
    _ session: URLSession, task: URLSessionTask,
    willPerformHTTPRedirection response: HTTPURLResponse, newRequest request: URLRequest,
    completionHandler: @escaping (URLRequest?) -> Void
  ) { completionHandler(nil) }
}
