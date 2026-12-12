import Foundation

struct ChecklistRow: Identifiable {
  let item: WorkItem
  let kind: String
  let late: Bool
  var id: String { "\(kind):\(item.id)" }
}

extension WorkItem {
  // Prefer today's reservation, then today's deadline. Earlier work rolls forward once.
  func checklistOrder(day: DateInterval) -> (Int, Date, String) {
    guard active else { return (3, .distantFuture, id) }
    let dates = [parseDate(scheduledAt), parseDate(dueAt)].compactMap { $0 }
    if let today = dates.first(where: { $0 >= day.start && $0 < day.end }) {
      return (0, today, id)
    }
    guard let first = dates.min() else { return (3, .distantFuture, id) }
    return (first < day.start ? 1 : 2, first, id)
  }

  var completionVersion: String? {
    if let revision, revision > 0 { return String(revision) }
    return updatedAt
  }
}

extension NativeSnapshot {
  func todayChecklist(tasks includeTasks: Bool, reminders includeReminders: Bool, now: Date)
    -> [ChecklistRow]
  {
    let day = calendar.dateInterval(of: .day, for: now)!
    var rows: [(Int, Date, ChecklistRow)] = []
    for (kind, items) in [
      ("task", includeTasks ? tasks : []),
      ("reminder", includeReminders ? reminders : []),
    ] {
      for item in items {
        let (rank, time, _) = item.checklistOrder(day: day)
        guard rank < 2 else { continue }
        let late = kind == "task" && (parseDate(item.dueAt) ?? .distantFuture) < now
        rows.append((rank, time, ChecklistRow(item: item, kind: kind, late: late)))
      }
    }
    return rows.sorted { ($0.0, $0.1, $0.2.id) < ($1.0, $1.1, $1.2.id) }.map { $0.2 }
  }

  func checklistRefreshDates(now: Date, includeTasks: Bool) -> [Date] {
    let midnight = calendar.dateInterval(of: .day, for: now)!.end
    var dates = [midnight]
    if let generated = parseDate(generatedAt), generated.addingTimeInterval(900) > now {
      dates.append(generated.addingTimeInterval(900))
    }
    // Keep midnight and cache expiry even when a busy calendar exhausts the event budget.
    let eventsToday = events.flatMap {
      [parseDate($0.startsAt), parseDate($0.endsAt)].compactMap { $0 }
    }.filter { $0 > now && $0 < now.addingTimeInterval(86400) }
    dates += Set(eventsToday).sorted().prefix(24)
    if includeTasks {
      // Only the first nine rows can display a late label, even on the large widget.
      for task in todayChecklist(tasks: true, reminders: false, now: now).prefix(9).map(\.item) {
        if let due = parseDate(task.dueAt), due >= now && due < midnight {
          dates.append(due.addingTimeInterval(1))
        }
      }
    }
    return Set(dates).sorted()
  }

  func checklistIsStale(at date: Date) -> Bool {
    stale || date.timeIntervalSince(parseDate(generatedAt) ?? .distantPast) >= 900
  }
}

/// Bind a tap to the displayed record, not whatever revision happens to exist at execution.
struct ChecklistCompletion {
  let origin: String
  let account: String
  let kind: String
  let id: String
  let version: String

  static func fingerprint(kind: String, id: String, version: String) -> String {
    nativeFingerprint("\(kind)|\(id)|\(version)")
  }

  func matches(_ snapshot: NativeSnapshot) -> Bool {
    guard snapshot.serverUrl == origin, snapshot.accountId == account, !version.isEmpty else {
      return false
    }
    let items = kind == "task" ? snapshot.tasks : snapshot.reminders
    return items.contains { $0.id == id && $0.active && $0.completionVersion == version }
  }

  func run(
    snapshot: () -> NativeSnapshot?, credential: () throws -> String?,
    request: (String, String, Data?) async throws -> [String: Any],
    remove: () throws -> Void, now: () -> Date = Date.init
  ) async throws {
    let changed = NativeError.message("This checklist changed. Open nohmi to refresh.")
    guard ["task", "reminder"].contains(kind), UUID(uuidString: id) != nil,
      !account.isEmpty, try canonicalOrigin(origin) == origin
    else { throw changed }

    func session() throws -> String {
      let date = now()
      guard let current = snapshot(), matches(current), !current.checklistIsStale(at: date),
        let token = try credential(), !token.isEmpty
      else { throw changed }
      return token
    }

    let token = try session()
    let me = try await request("/v1/me", token, nil)
    guard let user = me["user"] as? [String: Any], user["id"] as? String == account,
      try session() == token
    else { throw changed }
    let path = "/v1/\(kind)s/\(id)"
    let existing = try await request(path, token, nil)
    guard let raw = existing[kind] as? [String: Any] else { throw changed }
    let item = try JSONDecoder().decode(
      WorkItem.self, from: JSONSerialization.data(withJSONObject: raw))
    guard item.id == id, item.active, item.completionVersion == version else { throw changed }
    let body: Data
    if kind == "task" {
      guard item.lifecycle == "open", let revision = item.revision else { throw changed }
      body = try JSONSerialization.data(withJSONObject: ["expectedRevision": revision])
    } else {
      guard let updated = item.updatedAt, parseDate(updated) != nil else { throw changed }
      body = try JSONSerialization.data(withJSONObject: [
        "completed": true, "expectedUpdatedAt": updated,
      ])
    }
    guard try session() == token else { throw changed }
    let result = try await request(path + "/complete", token, body)
    guard let completed = result[kind] as? [String: Any], completed["id"] as? String == id,
      parseDate(completed["completedAt"] as? String) != nil,
      kind != "task" || completed["lifecycle"] as? String == "completed"
    else { throw NativeError.message("nohmi did not confirm completion") }
    guard try credential() == token else { throw changed }
    try remove()
  }
}
