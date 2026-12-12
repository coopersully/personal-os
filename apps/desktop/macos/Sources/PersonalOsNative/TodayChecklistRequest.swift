import Foundation

/// The app and widget share a session marker. Each request uses credentials for that
/// exact marker, including when a switch happens between reading it and opening Keychain.
struct TodayChecklistLoader {
  enum Failure: LocalizedError {
    case signedOut, locked, unavailable, incomplete, stale

    var errorDescription: String? {
      switch self {
      case .signedOut: return "Sign in to nohmi to see your day."
      case .locked: return "Unlock to see your day."
      case .stale: return "This checklist changed. Open nohmi to check the item."
      case .unavailable, .incomplete: return "Open nohmi to check your latest list."
      }
    }
  }

  enum Display {
    case ready(TodayChecklistSnapshot, interactive: Bool)
    case count(Int)
  }

  var identity: () -> String?
  var access: (String) -> MailWidgetAccess<MailWidgetCredentials>
  var cache: TodayChecklistCache?
  var send: (URLRequest, MailWidgetCredentials) async throws -> (Data, HTTPURLResponse)

  private func check(_ owner: String) throws {
    guard identity() == owner else { throw Failure.signedOut }
  }

  private func forget(_ owner: String) {
    if cache?.read(identity: owner) != nil { cache?.clear() }
  }

  func load(now: Date = Date(), calendar: Calendar = .current) async throws -> Display {
    guard let owner = identity() else {
      cache?.clear()
      throw Failure.signedOut
    }
    let credentials: MailWidgetCredentials
    switch access(owner) {
    case .signedIn(let value): credentials = value
    case .signedOut:
      forget(owner)
      throw Failure.signedOut
    case .locked:
      return try count(owner, now: now, calendar: calendar, missing: .locked)
    case .unavailable:
      return try count(owner, now: now, calendar: calendar, missing: .unavailable)
    }
    var snapshot: TodayChecklistSnapshot
    do {
      snapshot = try await fetch(credentials, owner: owner, now: now, calendar: calendar)
    } catch let error as Failure {
      throw error
    } catch {
      // A timeout is not evidence that a cached item is still assigned to this person.
      return try count(owner, now: now, calendar: calendar, missing: .unavailable)
    }
    try check(owner)
    // Locking during a refresh must not publish an unlocked entry.
    switch access(owner) {
    case .signedIn: break
    case .signedOut:
      forget(owner)
      throw Failure.signedOut
    case .locked, .unavailable:
      try check(owner)
      return .count(snapshot.rows(now: now, calendar: calendar).count)
    }
    try check(owner)
    var interactive = false
    if let cache {
      // A second size can request a preview without invalidating unchanged buttons.
      if let previous = cache.read(identity: owner), previous.items == snapshot.items {
        snapshot.generation = previous.generation
      }
      try check(owner)
      do {
        try cache.write(snapshot, identity: owner)
        interactive = true
      } catch {
        forget(owner)
      }
    }
    try check(owner)
    return .ready(snapshot, interactive: interactive)
  }

  private func count(_ owner: String, now: Date, calendar: Calendar, missing: Failure) throws
    -> Display
  {
    let cached = cache?.read(identity: owner)
    try check(owner)
    guard let cached else { throw missing }
    let remaining = cached.rows(now: now, calendar: calendar).count
    try check(owner)
    return .count(remaining)
  }

  func complete(id: String, kind: TodayChecklistItem.Kind, generation: String) async throws {
    guard let owner = identity(), let cache, let snapshot = cache.read(identity: owner),
      snapshot.generation == generation,
      let item = snapshot.items.first(where: { $0.id == id && $0.kind == kind })
    else { throw Failure.stale }
    let credentials: MailWidgetCredentials
    switch access(owner) {
    case .signedIn(let value): credentials = value
    case .signedOut:
      forget(owner)
      throw Failure.signedOut
    case .locked: throw Failure.locked
    case .unavailable: throw Failure.unavailable
    }
    let collection = kind == .task ? "tasks" : "reminders"
    guard let origin = URL(string: credentials.origin), !id.isEmpty,
      !id.contains("/"), id != ".", id != ".."
    else { throw Failure.stale }
    var request = URLRequest(url: origin.appendingPathComponent("v1/\(collection)/\(id)/complete"))
    request.httpMethod = "POST"
    request.setValue("application/json", forHTTPHeaderField: "Content-Type")
    switch kind {
    case .task:
      guard let revision = item.revision else { throw Failure.stale }
      request.httpBody = try JSONEncoder().encode(["expectedRevision": revision])
    case .reminder:
      guard let timestamp = item.updatedAt else { throw Failure.stale }
      request.httpBody = try JSONSerialization.data(withJSONObject: [
        "completed": true, "expectedUpdatedAt": timestamp,
      ])
    }
    _ = try await perform(request, credentials, owner: owner)
    guard let current = cache.read(identity: owner), current.generation == generation else {
      return
    }
    try check(owner)
    do {
      try cache.write(current.removing(id: id, kind: kind), identity: owner)
    } catch {
      // The server committed. Invalidate stale buttons without asking for a retry.
      forget(owner)
    }
  }

  private func perform(_ request: URLRequest, _ credentials: MailWidgetCredentials, owner: String)
    async throws -> Data
  {
    try check(owner)
    let (data, response) = try await send(request, credentials)
    if response.statusCode == 401 || response.statusCode == 403 {
      forget(owner)
      throw response.statusCode == 401 ? Failure.signedOut : Failure.unavailable
    }
    try check(owner)
    guard (200..<300).contains(response.statusCode) else { throw Failure.unavailable }
    guard data.count <= 2 * 1024 * 1024 else { throw Failure.incomplete }
    return data
  }

  private struct Page: Decodable {
    struct Row: Decodable {
      struct Record: Decodable {
        let id: String
        let title: String
        let dueAt: String?
        let scheduledAt: String?
        let revision: Int?
        let updatedAt: String?
      }
      let kind: TodayChecklistItem.Kind
      let record: Record
    }
    let items: [Row]
    let nextCursor: String?
    let total: Int
  }

  private func fetch(
    _ credentials: MailWidgetCredentials, owner: String, now: Date, calendar: Calendar
  )
    async throws -> TodayChecklistSnapshot
  {
    let start = calendar.startOfDay(for: now)
    guard
      let end = calendar.date(
        byAdding: .day, value: TodayChecklistSnapshot.lookaheadDays + 1,
        to: start)
    else { throw Failure.unavailable }
    let formatter = ISO8601DateFormatter()
    let deadline = ContinuousClock.now.advanced(by: .seconds(20))
    // The personal workspace includes incoming assignments and excludes work handed off.
    // A reservation can have no deadline, or a deadline beyond the lookahead.
    let due = try await list(
      credentials, owner: owner, deadline: deadline,
      filters: [URLQueryItem(name: "dueBefore", value: formatter.string(from: end))])
    let reserved = try await list(
      credentials, owner: owner, deadline: deadline,
      filters: [
        URLQueryItem(name: "kind", value: "task"),
        URLQueryItem(name: "scheduledAfter", value: formatter.string(from: start)),
        URLQueryItem(name: "scheduledBefore", value: formatter.string(from: end)),
      ])
    let ids = Set(due.filter { $0.kind == .task }.map(\.id))
    return TodayChecklistSnapshot(
      version: TodayChecklistSnapshot.supportedVersion,
      generatedAt: formatter.string(from: now),
      items: due + reserved.filter { !ids.contains($0.id) })
  }

  private func list(
    _ credentials: MailWidgetCredentials, owner: String,
    deadline: ContinuousClock.Instant, filters: [URLQueryItem]
  ) async throws -> [TodayChecklistItem] {
    var items: [TodayChecklistItem] = []
    var cursor: String?
    var total: Int?
    for _ in 0..<5 {
      guard var url = URLComponents(string: credentials.origin + "/v1/task-workspace") else {
        throw Failure.unavailable
      }
      url.queryItems =
        filters + [
          URLQueryItem(name: "view", value: "all"), URLQueryItem(name: "status", value: "open"),
          URLQueryItem(name: "limit", value: "100"),
        ] + (cursor.map { [URLQueryItem(name: "cursor", value: $0)] } ?? [])
      let seconds = ContinuousClock.now.duration(to: deadline).components.seconds
      guard let endpoint = url.url, seconds > 0 else { throw Failure.incomplete }
      let data = try await perform(
        URLRequest(url: endpoint, timeoutInterval: Double(seconds)),
        credentials, owner: owner)
      let page = try JSONDecoder().decode(Page.self, from: data)
      guard total == nil || total == page.total else { throw Failure.incomplete }
      total = page.total
      items += try page.items.map {
        let r = $0.record
        guard !r.id.isEmpty, r.dueAt == nil || parseDate(r.dueAt) != nil,
          r.scheduledAt == nil || parseDate(r.scheduledAt) != nil,
          $0.kind == .task ? r.revision != nil : parseDate(r.updatedAt) != nil
        else { throw Failure.incomplete }
        return TodayChecklistItem(
          id: r.id, kind: $0.kind, title: r.title, dueAt: r.dueAt,
          scheduledAt: r.scheduledAt, revision: r.revision, updatedAt: r.updatedAt)
      }
      guard let next = page.nextCursor else {
        guard items.count == page.total, Set(items.map(\.id)).count == page.total else {
          throw Failure.incomplete
        }
        return items
      }
      cursor = next
    }
    throw Failure.incomplete
  }
}
