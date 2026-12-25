import Foundation

// Both widget sizes and each AppIntent create separate loaders. Serialize cache
// decisions in this process, leaving network waits free to overlap.
@globalActor
private actor ChecklistState {
  static let shared = ChecklistState()
}

/// The app and widget share a session marker. Each request uses credentials for that
/// exact marker, including when a switch happens between reading it and opening Keychain.
struct TodayChecklistLoader {
  enum Failure: LocalizedError {
    case signedOut, locked, unavailable, incomplete, stale, pending

    var errorDescription: String? {
      switch self {
      case .signedOut: return "Sign in to nohmi to see your day."
      case .locked: return "Unlock to see your day."
      case .pending: return "This item is already being checked off."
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
}

@ChecklistState
extension TodayChecklistLoader {
  private func activeOwner() throws -> String {
    guard let owner = identity() else {
      cache?.clear()
      throw Failure.signedOut
    }
    return owner
  }

  private func check(_ owner: String) throws {
    guard identity() == owner else {
      forget(owner)
      throw Failure.signedOut
    }
  }

  private func forget(_ owner: String) {
    if cache?.read(identity: owner) != nil { cache?.clear() }
  }

  // A locked Keychain permits a count. An unavailable one can mean the marker
  // and token belong to different sessions, so it must not expose even a count.
  private func session(_ owner: String) throws -> MailWidgetCredentials? {
    try check(owner)
    let result = access(owner)
    try check(owner)
    switch result {
    case .signedIn(let credentials): return credentials
    case .signedOut:
      forget(owner)
      throw Failure.signedOut
    case .locked: return nil
    case .unavailable: throw Failure.unavailable
    }
  }

  func load(now: Date = Date(), calendar: Calendar = .current) async throws
    -> Display
  {
    let owner = try activeOwner()
    guard let credentials = try session(owner) else {
      return try count(owner, now: now, calendar: calendar, missing: .locked)
    }
    let initial = cache?.read(identity: owner)
    var snapshot: TodayChecklistSnapshot
    do {
      snapshot = try await fetch(credentials, owner: owner, now: now, calendar: calendar)
    } catch let error as Failure {
      throw error
    } catch {
      let locked = try session(owner) == nil
      return try count(
        owner, now: now, calendar: calendar, missing: locked ? .locked : .unavailable)
    }
    let locked = try session(owner) == nil
    let current = cache?.read(identity: owner)
    try check(owner)
    // A check-off, refusal or another refresh may have committed while the GET
    // was suspended. Never restore an older list over that newer decision.
    let superseded = current != initial
    if superseded {
      guard let current else { throw Failure.unavailable }
      snapshot = current
    }
    if locked {
      return .count(snapshot.rows(now: now, calendar: calendar).count)
    }
    if superseded { return .ready(snapshot, interactive: true) }
    var interactive = false
    if let cache {
      // A second size can request a preview without invalidating unchanged buttons.
      if let current, current.items == snapshot.items {
        snapshot.generation = current.generation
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

  private func count(
    _ owner: String, now: Date, calendar: Calendar, missing: Failure
  ) throws
    -> Display
  {
    let cached = cache?.read(identity: owner)
    try check(owner)
    guard let cached else { throw missing }
    let remaining = cached.rows(now: now, calendar: calendar).count
    try check(owner)
    return .count(remaining)
  }

  private struct Completion: Hashable {
    let owner: String
    let kind: TodayChecklistItem.Kind
    let id: String
  }
  private static var pending = Set<Completion>()

  func complete(id: String, kind: TodayChecklistItem.Kind, generation: String)
    async throws
  {
    let owner = try activeOwner()
    guard let cache, let snapshot = cache.read(identity: owner),
      snapshot.generation == generation,
      let item = snapshot.items.first(where: { $0.id == id && $0.kind == kind })
    else { throw Failure.stale }
    guard let credentials = try session(owner) else { throw Failure.locked }
    let completion = Completion(owner: owner, kind: kind, id: id)
    guard Self.pending.insert(completion).inserted else { throw Failure.pending }
    defer { Self.pending.remove(completion) }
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
    // A refresh may have changed unrelated rows while the POST was in flight.
    // Remove the acknowledged revision only, preserving any later edit or reopen.
    guard let current = cache.read(identity: owner), current.items.contains(item) else { return }
    try check(owner)
    do {
      try cache.write(current.removing(id: id, kind: kind), identity: owner)
    } catch {
      // The server committed. Invalidate stale buttons without asking for a retry.
      forget(owner)
    }
  }

  private func perform(
    _ request: URLRequest, _ credentials: MailWidgetCredentials, owner: String
  )
    async throws -> Data
  {
    try check(owner)
    let data: Data
    let response: HTTPURLResponse
    do {
      (data, response) = try await send(request, credentials)
    } catch {
      try check(owner)
      throw error
    }
    if response.statusCode == 401 || response.statusCode == 403 {
      forget(owner)
      throw response.statusCode == 401 ? Failure.signedOut : Failure.unavailable
    }
    try check(owner)
    guard (200..<300).contains(response.statusCode) else { throw Failure.unavailable }
    guard data.count <= 2 * 1024 * 1024 else { throw Failure.incomplete }
    return data
  }
}

extension TodayChecklistLoader {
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
    // The list matters more than the count, so only a refused session stops here.
    let finished: Int?
    do {
      finished = try await finishedToday(
        credentials, owner: owner, deadline: deadline, start: start, calendar: calendar)
    } catch Failure.signedOut {
      throw Failure.signedOut
    } catch {
      finished = nil
    }
    return TodayChecklistSnapshot(
      version: TodayChecklistSnapshot.supportedVersion,
      generatedAt: formatter.string(from: now),
      items: due + reserved.filter { !ids.contains($0.id) }, finishedToday: finished)
  }

  private struct FinishedPage: Decodable {
    struct Row: Decodable {
      struct Record: Decodable {
        let completedAt: String?
        let dueAt: String?
        let scheduledAt: String?
        let workDay: String?
        let lifecycle: String?
        let assigneeUserId: String?
      }
      let kind: TodayChecklistItem.Kind
      let record: Record
      let relevantAt: String?
    }
    let items: [Row]
    let nextCursor: String?
  }

  /// What was finished today of what was planned or due by today, as To-do counts it
  /// (picture-logic.ts). Nil when one page of history doesn't reach back to this morning.
  private func finishedToday(
    _ credentials: MailWidgetCredentials, owner: String, deadline: ContinuousClock.Instant,
    start: Date, calendar: Calendar
  ) async throws -> Int? {
    let seconds = ContinuousClock.now.duration(to: deadline).components.seconds
    guard var url = URLComponents(string: credentials.origin + "/v1/task-workspace"),
      let end = calendar.dateInterval(of: .day, for: start)?.end, seconds > 0
    else { return nil }
    url.queryItems = [
      URLQueryItem(name: "view", value: "history"), URLQueryItem(name: "limit", value: "100"),
    ]
    guard let endpoint = url.url else { return nil }
    let page = try JSONDecoder().decode(
      FinishedPage.self,
      from: await perform(
        URLRequest(url: endpoint, timeoutInterval: Double(min(8, seconds))), credentials,
        owner: owner))
    if page.nextCursor != nil {
      guard let oldest = page.items.last.flatMap({ parseDate($0.relevantAt) }), oldest < start
      else { return nil }
    }
    let day = calendar.dateComponents([.year, .month, .day], from: start)
    let today = String(format: "%04d-%02d-%02d", day.year ?? 0, day.month ?? 0, day.day ?? 0)
    return page.items.filter { row in
      let record = row.record
      guard let done = parseDate(record.completedAt), done >= start, done < end else {
        return false
      }
      func by(_ raw: String?) -> Bool { parseDate(raw).map { $0 < end } ?? false }
      guard row.kind == .task else { return by(record.dueAt) }
      // The widget doesn't know who it is, so work with a named owner is left out.
      guard record.lifecycle == "completed", record.assigneeUserId == nil else { return false }
      return by(record.dueAt) || by(record.scheduledAt)
        || record.workDay.map { $0 <= today } == true
    }.count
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
