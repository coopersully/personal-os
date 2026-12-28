import AppKit
import Darwin
import Foundation
import UserNotifications

/// UserNotifications looks in Library/Sounds, not Tauri's Resources/sounds folder.
enum NotificationSound {
  static let filename = "nohmi-notification-soft-click.wav"
  static var softClick: UNNotificationSound {
    UNNotificationSound(named: UNNotificationSoundName(rawValue: filename))
  }
  static func install() throws {
    guard let source = Bundle.main.url(forResource: "notification-soft-click", withExtension: "wav", subdirectory: "sounds") else {
      throw NativeError.message("The notification sound is missing. Reinstall nohmi to restore it.")
    }
    let library = try FileManager.default.url(for: .libraryDirectory, in: .userDomainMask, appropriateFor: nil, create: true)
    let directory = library.appendingPathComponent("Sounds", isDirectory: true)
    try FileManager.default.createDirectory(at: directory, withIntermediateDirectories: true)
    let destination = directory.appendingPathComponent(filename)
    let data = try Data(contentsOf: source)
    if (try? Data(contentsOf: destination)) != data { try data.write(to: destination, options: .atomic) }
  }
}

/// Serializes OS additions across invalidation. A stale in-flight add is removed before
/// a newer replacement with the same identifier is allowed to reach the OS.
final class NotificationDeliveryQueue {
  private var generation = 0
  private var tail: Task<Void, Never>?
  private let submit: (UNNotificationRequest) async throws -> Void
  private let remove: ([String]) -> Void
  init(
    submit: @escaping (UNNotificationRequest) async throws -> Void,
    remove: @escaping ([String]) -> Void
  ) {
    self.submit = submit
    self.remove = remove
  }
  func invalidate() { generation += 1 }
  func enqueue(_ request: UNNotificationRequest, completion: @escaping (Result<Void, Error>) -> Void = { _ in }) {
    enqueue(request, currency: nil, completion: completion)
  }
  func enqueue(
    _ request: UNNotificationRequest, currency: (() -> Bool)?, completion: @escaping (Result<Void, Error>) -> Void = { _ in }
  ) {
    let expected = generation
    let preceding = tail
    tail = Task { @MainActor in
      await preceding?.value
      guard currency?() ?? (expected == self.generation) else { return }
      do {
        try await self.submit(request)
        guard currency?() ?? (expected == self.generation) else {
          self.remove([request.identifier])
          return
        }
        completion(.success(()))
      } catch {
        // A failed old-generation submission must not erase the new generation's ledger or outbox.
        guard currency?() ?? (expected == self.generation) else { return }
        completion(.failure(error))
      }
    }
  }
  func drain() async { await tail?.value }
}

final class NotificationHandoffPolicy {
  private var preferences = NotificationPreferences()
  private(set) var generation = 0
  func update(_ next: NotificationPreferences) {
    if preferences != next { generation += 1 }
    preferences = next
  }
}

struct DeferredNotificationResponses<Response> {
  private(set) var values: [Response] = []
  private(set) var acceptsColdResponses = true
  private(set) var generation = 0
  mutating func append(_ response: Response) -> Bool {
    guard acceptsColdResponses else { return false }
    values = Array((values + [response]).suffix(8))
    return true
  }
  mutating func clear(preservingColdResponses: Bool = false) {
    guard !preservingColdResponses else { return }
    values = []
    acceptsColdResponses = false
    generation += 1
  }
  mutating func takeAfterAuthentication() -> [Response] {
    let pending = values
    values = []
    acceptsColdResponses = true
    return pending
  }
}

struct PendingMailDelivery: Codable, Equatable {
  var arrivalID: String
  var requestID: String
  var server: String
  var userID: String
  var mailAccountID: String
  var title: String
  var path: String
  var fireAt: Date
  var createdAt: Date
  var scheduledAt: Date?
  var identity: String { "\(server)|\(userID)" }
}

/// A bridge mail acknowledgment means its receipt is atomically persisted here.
/// Receipts become scheduled only after the OS accepts the request (or reports it already present).
final class MailDeliveryOutbox {
  let url: URL
  private(set) var receipts: [String: PendingMailDelivery]
  init(url: URL) throws {
    self.url = url
    if FileManager.default.fileExists(atPath: url.path) {
      let data = try Data(contentsOf: url)
      guard data.count <= 4 * 1024 * 1024 else {
        throw NativeError.message("Mail delivery outbox exceeds size limit")
      }
      receipts = try JSONDecoder().decode([String: PendingMailDelivery].self, from: data)
    } else {
      receipts = [:]
    }
  }
  private func save(_ next: [String: PendingMailDelivery]) throws {
    guard next != receipts else { return }
    try FileManager.default.createDirectory(
      at: url.deletingLastPathComponent(), withIntermediateDirectories: true,
      attributes: [.posixPermissions: 0o700])
    let data = try JSONEncoder().encode(next)
    guard data.count <= 4 * 1024 * 1024 else {
      throw NativeError.message("Mail delivery outbox is full")
    }
    try data.write(to: url, options: .atomic)
    try FileManager.default.setAttributes([.posixPermissions: 0o600], ofItemAtPath: url.path)
    let descriptor = Darwin.open(url.path, O_RDONLY)
    guard descriptor >= 0 else {
      throw NativeError.message("Could not persist mail delivery receipt")
    }
    defer { Darwin.close(descriptor) }
    guard fsync(descriptor) == 0 else {
      throw NativeError.message("Could not persist mail delivery receipt")
    }
    receipts = next
  }
  func accept(_ receipt: PendingMailDelivery) throws {
    guard receipts[receipt.arrivalID] == nil else { return }
    var next = receipts.filter {
      $0.value.scheduledAt == nil
        || $0.value.createdAt > receipt.createdAt.addingTimeInterval(-30 * 86400)
    }
    if next.count >= 4096,
      let oldest = next.values.filter({ $0.scheduledAt != nil }).min(by: {
        $0.createdAt < $1.createdAt
      })
    {
      next.removeValue(forKey: oldest.arrivalID)
    }
    guard next.count < 4096 else {
      throw NativeError.message("Mail delivery outbox is full; retry after reconciliation")
    }
    next[receipt.arrivalID] = receipt
    try save(next)
  }
  func markScheduled(_ arrivalIDs: [String], at date: Date) throws {
    var next = receipts
    for id in arrivalIDs where next[id] != nil { next[id]?.scheduledAt = date }
    try save(next)
  }
  func prune(identity: String, accountIDs: [String], preview: Bool) throws {
    var next = receipts.filter {
      $0.value.identity == identity && accountIDs.contains($0.value.mailAccountID)
    }
    if !preview { for id in Array(next.keys) { next[id]?.title = "New mail" } }
    try save(next)
  }
  func clear() throws {
    if FileManager.default.fileExists(atPath: url.path) {
      try FileManager.default.removeItem(at: url)
    }
    receipts = [:]
  }
}

enum NotificationCategories {
  static func identifier(_ kind: String) -> String { "personal-os." + kind }

  /// The workspace a notification belongs to, shown on its second line.
  static func workspace(_ kind: String) -> String {
    switch kind {
    case "mail": return "Mail"
    case "event", "meeting": return "Calendar"
    case "task", "reminder", "active-reminder": return "Tasks"
    case "summary": return "Today"
    default: return ""
    }
  }

  static func registration(
    existing: Set<UNNotificationCategory>, requests: [UNNotificationRequest]
  ) -> Set<UNNotificationCategory> {
    let open = UNNotificationAction(identifier: "open", title: "Open nohmi", options: .foreground)
    let complete = UNNotificationAction(identifier: "complete", title: "Complete", options: [])
    let snooze = UNNotificationAction(identifier: "snooze", title: "Snooze 10 minutes", options: [])
    let join = UNNotificationAction(identifier: "join", title: "Join meeting", options: .foreground)
    let definitions = [
      ("active-reminder", [open, complete]),
      ("task", [open, complete, snooze]), ("reminder", [open, complete, snooze]),
      ("event", [open]), ("meeting", [open, join]), ("mail", [open]), ("summary", [open]),
    ]
    let current = Set(definitions.map { kind, actions in
      UNNotificationCategory(identifier: identifier(kind), actions: actions, intentIdentifiers: [])
    })
    let currentIDs = Set(current.map(\.identifier))
    let inUse = Set(requests.map { $0.content.categoryIdentifier })
    return current.union(existing.filter {
      inUse.contains($0.identifier) && !currentIDs.contains($0.identifier)
    })
  }
}

enum PendingNotificationPolicy {
  static func refreshed(
    _ request: UNNotificationRequest, snapshot s: NativeSnapshot,
    preferences p: NotificationPreferences, now: Date, managedIDs: Set<String> = []
  ) -> UNNotificationRequest? {
    guard !managedIDs.contains(request.identifier) else { return nil }
    let info = request.content.userInfo
    guard NotificationEligibility.isCurrent(info, snapshot: s, preferences: p, now: now),
      let c = request.content.mutableCopy() as? UNMutableNotificationContent
    else { return nil }
    let kind = info["kind"] as? String ?? ""
    let id = info["id"] as? String ?? ""
    var fire =
      (info["fireAt"] as? Double).map(Date.init(timeIntervalSince1970:))
      ?? (request.trigger as? UNTimeIntervalNotificationTrigger)?.nextTriggerDate()
      ?? (request.trigger as? UNCalendarNotificationTrigger)?.nextTriggerDate()
      ?? now.addingTimeInterval(1)
    if info["snoozed"] as? Bool != true {
      if kind == "event" {
        guard let event = s.events.first(where: { $0.id == id }), !event.allDay,
          let start = parseDate(event.startsAt)
        else { return nil }
        fire = start.addingTimeInterval(-Double(min(max(p.advanceMinutes, 0), 1440)) * 60)
      } else if kind == "task" || kind == "reminder" {
        guard let due = parseDate(info["occurrence"] as? String) else { return nil }
        fire = due
      }
    }
    fire = AlertPlanner.afterQuietHours(
      max(fire, now.addingTimeInterval(1)), preferences: p, calendar: s.calendar)
    if kind == "event", let event = s.events.first(where: { $0.id == id }),
      fire >= (parseDate(event.endsAt) ?? .distantPast)
    {
      return nil
    }
    c.categoryIdentifier = NotificationCategories.identifier(
      validMeetingURL(info["conferenceUrl"] as? String) == nil ? kind : "meeting")
    c.userInfo["fireAt"] = fire.timeIntervalSince1970
    c.subtitle = NotificationCategories.workspace(kind)
    c.sound = p.sound ? NotificationSound.softClick : nil
    if !p.preview {
      c.title =
        kind == "mail" ? "New mail" : (kind == "event" ? "Upcoming event" : "Due item in nohmi")
      c.body = "Open nohmi to view details"
    }
    return UNNotificationRequest(
      identifier: request.identifier, content: c,
      trigger: UNTimeIntervalNotificationTrigger(
        timeInterval: max(1, fire.timeIntervalSince(now)), repeats: false))
  }
}

enum NotificationMaintenance {
  static let testIdentifier = "nohmi.notification-test"
  static func removableIdentifiers(_ requests: [UNNotificationRequest], keeping keep: (UNNotificationRequest) -> Bool) -> [String] {
    requests.filter { $0.identifier != testIdentifier && !keep($0) }.map(\.identifier)
  }
}

final class NotificationController: NSObject, UNUserNotificationCenterDelegate, ActiveReminderNotificationSink {
  private var activeManagedIDs = Set<String>()
  private var activeOwnershipIDs = Set<String>()
  private var activeShownIDs = Set<String>()
  private var activeSources: [String: String] = [:]
  private var activeSignatures: [String: String] = [:]
  private var activeEpoch = 0
  private var ordinaryHandoffs: [String: UUID] = [:]
  private let handoffPolicy = NotificationHandoffPolicy()
  var onActiveComplete: (([AnyHashable: Any]) -> Void)?
  private let center = UNUserNotificationCenter.current()
  private var revision = 0
  private lazy var categoryRegistration = Task<Void, Never> { [center] in
    let existing = await center.notificationCategories()
    let pending = await center.pendingNotificationRequests()
    let delivered = await center.deliveredNotifications()
    center.setNotificationCategories(
      NotificationCategories.registration(
        existing: existing, requests: pending + delivered.map(\.request)))
  }
  private lazy var deliveryQueue = NotificationDeliveryQueue(
    submit: { [center, categoryRegistration] request in
      await categoryRegistration.value
      try await center.add(request)
    },
    remove: { [center] ids in center.removePendingNotificationRequests(withIdentifiers: ids) })
  // Manual tests survive routine snapshot reconciliation; account clearing still fences them.
  private lazy var testDeliveryQueue = NotificationDeliveryQueue(
    submit: { [center] request in try await center.add(request) },
    remove: { [center] ids in center.removePendingNotificationRequests(withIdentifiers: ids) })
  var testNotificationStatus = "idle"
  private var deferredResponses = DeferredNotificationResponses<UNNotificationResponse>()
  private var outbox: MailDeliveryOutbox?
  private var mailSubmissions = Set<String>()
  private static var outboxURL: URL {
    FileManager.default.urls(for: .applicationSupportDirectory, in: .userDomainMask)[0]
      .appendingPathComponent("app.personal-os.desktop/notification-outbox-v1.json")
  }
  private func mailOutbox() throws -> MailDeliveryOutbox {
    if let outbox { return outbox }
    let loaded = try MailDeliveryOutbox(url: Self.outboxURL)
    outbox = loaded
    return loaded
  }
  private var ledger = NativePreference.loadNotificationLedger(in: .standard)
  var permission = "notDetermined"
  var permissionPending = false
  var alertAvailable = false
  var soundAvailable = false
  var lastError: String?
  var snapshot: NativeSnapshot?
  var preferences = NotificationPreferences()
  var onAction: (([String: Any]) -> Void)?
  override init() {
    super.init()
    center.delegate = self
    do { try NotificationSound.install() } catch { lastError = error.localizedDescription }
    _ = categoryRegistration
    refreshPermission()
  }
  func refreshPermission(completion: (() -> Void)? = nil) {
    center.getNotificationSettings { settings in
      DispatchQueue.main.async {
        self.permission =
          settings.authorizationStatus == .notDetermined
          ? "notDetermined" : (settings.authorizationStatus == .denied ? "denied" : "authorized")
        self.alertAvailable = settings.alertSetting == .enabled
        self.soundAvailable = settings.soundSetting == .enabled
        completion?()
      }
    }
  }
  func requestPermission() {
    guard !permissionPending else { return }
    permissionPending = true
    lastError = nil
    center.getNotificationSettings { settings in
      // macOS only prompts for an undecided authorization. A denial needs Settings.
      if settings.authorizationStatus == .denied {
        DispatchQueue.main.async {
          self.permissionPending = false
          self.refreshPermission()
          guard let url = URL(string: "x-apple.systempreferences:com.apple.Notifications-Settings.extension"),
            NSWorkspace.shared.open(url) else {
            self.lastError = "Could not open macOS notification settings. Open System Settings → Notifications and allow nohmi."
            return
          }
        }
        return
      }
      self.center.requestAuthorization(options: [.alert, .sound, .badge]) { _, error in
        DispatchQueue.main.async {
          self.lastError = error.map { _ in
            "macOS could not authorize notifications. Check System Settings → Notifications, or install the signed nohmi release."
          }
          self.refreshPermission { self.permissionPending = false }
        }
      }
    }
  }
  func persist() {
    let cutoff = Date().addingTimeInterval(-30 * 86400).timeIntervalSince1970
    ledger = ledger.filter { $0.value > cutoff }
    if ledger.count > 4096 {
      ledger = Dictionary(
        uniqueKeysWithValues: ledger.sorted { $0.value > $1.value }.prefix(4096).map {
          ($0.key, $0.value)
        })
    }
    NativePreference.saveNotificationLedger(ledger, in: .standard)
  }
  func clear(preservingColdResponses: Bool = false, preservingTest: Bool = false) {
    activeEpoch += 1
    ordinaryHandoffs = [:]
    activeManagedIDs = []; activeOwnershipIDs = []; activeShownIDs = []; activeSources = [:]; activeSignatures = [:]
    revision += 1
    deliveryQueue.invalidate()
    deferredResponses.clear(preservingColdResponses: preservingColdResponses)
    mailSubmissions = []
    do {
      if let outbox {
        try outbox.clear()
      } else if FileManager.default.fileExists(atPath: Self.outboxURL.path) {
        try FileManager.default.removeItem(at: Self.outboxURL)
      }
    } catch { lastError = error.localizedDescription }
    snapshot = nil
    if preservingTest {
      let expected = revision
      center.getPendingNotificationRequests { requests in
        DispatchQueue.main.async {
          guard expected == self.revision else { return }
          self.center.removePendingNotificationRequests(withIdentifiers: NotificationMaintenance.removableIdentifiers(requests, keeping: { _ in false }))
        }
      }
      center.getDeliveredNotifications { notifications in
        DispatchQueue.main.async {
          guard expected == self.revision else { return }
          self.center.removeDeliveredNotifications(withIdentifiers: NotificationMaintenance.removableIdentifiers(notifications.map(\.request), keeping: { _ in false }))
        }
      }
    } else {
      testDeliveryQueue.invalidate()
      testNotificationStatus = "idle"
      center.removeAllPendingNotificationRequests()
      center.removeAllDeliveredNotifications()
    }
    ledger = [:]
    persist()
  }
  func reconcile(_ s: NativeSnapshot, preferences p: NotificationPreferences) {
    let privacyChanged = preferences.preview != p.preview
    handoffPolicy.update(p)
    snapshot = s
    preferences = p
    let responses = deferredResponses.takeAfterAuthentication()
    for response in responses {
      userNotificationCenter(center, didReceive: response, withCompletionHandler: {})
    }
    revision += 1
    deliveryQueue.invalidate()
    mailSubmissions = []
    let expected = revision
    if privacyChanged {
      // Privacy cleanup must survive later reconciliation revisions, while leaving
      // the explicit manual test visible until the user dismisses it.
      center.getDeliveredNotifications { delivered in
        self.center.removeDeliveredNotifications(
          withIdentifiers: NotificationMaintenance.removableIdentifiers(delivered.map(\.request), keeping: { _ in false }))
      }
    }
    guard p.enabled else {
      clear(preservingTest: true)
      snapshot = s
      return
    }
    var planningSnapshot = s
    planningSnapshot.tasks.removeAll { activeOwnershipIDs.contains(notificationID(s.identity, "task", $0.id, $0.dueAt ?? "")) }
    planningSnapshot.reminders.removeAll { activeOwnershipIDs.contains(notificationID(s.identity, "reminder", $0.id, $0.dueAt ?? "")) }
    let plan = AlertPlanner.plan(snapshot: planningSnapshot, preferences: p, now: Date())
    center.getPendingNotificationRequests { pending in
      self.center.getDeliveredNotifications { delivered in
        DispatchQueue.main.async {
          guard expected == self.revision else { return }
          let desired = Set(plan.map(\.identifier)).union(self.activeManagedIDs)
          let pendingByID = Dictionary(
            pending.map { (canonicalNotificationID($0.identifier), $0) },
            uniquingKeysWith: { existing, other in
              canonicalNotificationID(other.identifier) == other.identifier ? other : existing
            })
          let preserved = Dictionary(
            uniqueKeysWithValues: pending.compactMap {
              request -> (String, UNNotificationRequest)? in
              guard
                s.stale || request.content.userInfo["snoozed"] as? Bool == true
                  || request.content.userInfo["kind"] as? String == "mail",
                let refreshed = PendingNotificationPolicy.refreshed(
                  request, snapshot: s, preferences: p, now: Date(), managedIDs: self.activeManagedIDs)
              else { return nil }
              return (request.identifier, refreshed)
            })
          let obsolete = NotificationMaintenance.removableIdentifiers(pending) { request in
            if self.activeManagedIDs.contains(request.identifier) { return true }
            if s.stale || request.content.userInfo["snoozed"] as? Bool == true
              || request.content.userInfo["kind"] as? String == "mail"
            {
              return preserved[request.identifier] != nil
            }
            let canonical = canonicalNotificationID(request.identifier)
            return desired.contains(canonical) && pendingByID[canonical]?.identifier == request.identifier
          }
          self.center.removePendingNotificationRequests(withIdentifiers: obsolete)
          for request in preserved.values { self.enqueue(request) }
          self.center.removeDeliveredNotifications(
            withIdentifiers: NotificationMaintenance.removableIdentifiers(delivered.map(\.request)) {
              self.isCurrent($0.content.userInfo)
            })
          for notification in delivered {
            self.ledger[canonicalNotificationID(notification.request.identifier)] = notification.date.timeIntervalSince1970
          }
          for alert in plan where !self.activeManagedIDs.contains(alert.identifier) {
            // Replacing an existing pending identifier updates content/sound and scheduling; the ledger only suppresses requests absent from the OS after their due time.
            if pendingByID[alert.identifier] == nil, let fire = self.ledger[alert.identifier],
              fire <= Date().timeIntervalSince1970
            {
              continue
            }
            self.add(
              alert, snapshot: s, preferences: p,
              replacing: pendingByID[alert.identifier]?.identifier)
          }
          self.persist()
          self.retryMail(
            knownIDs: Set((pending.map(\.identifier) + delivered.map { $0.request.identifier }).map(canonicalNotificationID)))
        }
      }
    }
  }
  func add(
    _ alert: PlannedAlert, snapshot s: NativeSnapshot, preferences p: NotificationPreferences,
    replacing identifier: String? = nil
  ) {
    let content = UNMutableNotificationContent()
    content.title = alert.title
    content.subtitle = NotificationCategories.workspace(alert.kind)
    content.body = alert.body
    content.categoryIdentifier = NotificationCategories.identifier(
      alert.conferenceURL == nil ? alert.kind : "meeting")
    if p.sound { content.sound = NotificationSound.softClick }
    let occurrence =
      alert.kind == "event"
      ? s.events.first { $0.id == alert.materialID }?.startsAt
      : (alert.kind == "task" ? s.tasks : s.reminders).first { $0.id == alert.materialID }?.dueAt
    content.userInfo = [
      "kind": alert.kind, "id": alert.materialID, "path": alert.path, "serverUrl": s.serverUrl,
      "accountId": s.accountId, "conferenceUrl": alert.conferenceURL ?? "",
      "occurrence": occurrence ?? "", "fireAt": alert.fireAt.timeIntervalSince1970,
    ]
    let request = UNNotificationRequest(
      identifier: identifier ?? alert.identifier, content: content,
      trigger: UNTimeIntervalNotificationTrigger(
        timeInterval: max(1, alert.fireAt.timeIntervalSinceNow), repeats: false))
    enqueue(request, ledgerID: alert.identifier, fireAt: alert.fireAt)
  }
  private func enqueue(
    _ request: UNNotificationRequest, ledgerID: String? = nil, fireAt: Date? = nil,
    completion: @escaping (Result<Void, Error>) -> Void = { _ in }
  ) {
    deliveryQueue.enqueue(request) { result in
      switch result {
      case .success:
        if let ledgerID { self.ledger[ledgerID] = (fireAt ?? Date()).timeIntervalSince1970 }
      case .failure(let error): self.lastError = error.localizedDescription
      }
      self.persist()
      completion(result)
    }
  }

  func mail(
    id: String, title: String, path: String, accountID: String, userID: String, server: String
  ) throws {
    guard let s = snapshot, s.serverUrl == server, s.accountId == userID, preferences.enabled,
      preferences.mail, preferences.mailAccountIds.contains(accountID)
    else { return }
    let identifier = notificationID(s.identity, "mail", id)
    guard ledger[identifier] == nil else { return }
    let fire = AlertPlanner.afterQuietHours(
      Date().addingTimeInterval(1), preferences: preferences, calendar: s.calendar)
    let summary = fire.timeIntervalSinceNow > 60
    let outbox = try mailOutbox()
    if outbox.receipts.values.contains(where: {
      $0.identity == s.identity && canonicalNotificationID($0.arrivalID) == identifier
    }) {
      refreshMailDelivery()
      return
    }
    try outbox.accept(
      PendingMailDelivery(
        arrivalID: identifier,
        requestID: summary
          ? notificationID(s.identity, "mail-summary", accountID, fire.timeIntervalSince1970.description)
          : identifier,
        server: server, userID: userID, mailAccountID: accountID,
        title: summary
          ? "New mail in nohmi" : (preferences.preview ? String(title.prefix(240)) : "New mail"),
        path: summary ? "/mail" : path, fireAt: fire, createdAt: Date(), scheduledAt: nil))
    // Rust may now durably advance its cursor: retry material survives any scheduling failure or crash.
    refreshMailDelivery()
  }
  private func refreshMailDelivery() {
    let expected = revision
    center.getPendingNotificationRequests { pending in
      self.center.getDeliveredNotifications { delivered in
        DispatchQueue.main.async {
          guard expected == self.revision else { return }
          self.retryMail(
            knownIDs: Set((pending.map(\.identifier) + delivered.map { $0.request.identifier }).map(canonicalNotificationID)))
        }
      }
    }
  }
  private func retryMail(knownIDs: Set<String>) {
    guard let s = snapshot, preferences.enabled, preferences.mail else { return }
    do {
      let outbox = try mailOutbox()
      try outbox.prune(
        identity: s.identity, accountIDs: preferences.mailAccountIds, preview: preferences.preview)
      let groups = Dictionary(
        grouping: outbox.receipts.values.filter { $0.scheduledAt == nil },
        by: { canonicalNotificationID($0.requestID) })
      for (requestID, arrivals) in groups.sorted(by: { $0.key < $1.key }).prefix(16) {
        guard !mailSubmissions.contains(requestID), let first = arrivals.first else { continue }
        let ids = arrivals.map(\.arrivalID)
        if knownIDs.contains(requestID) {
          try outbox.markScheduled(ids, at: Date())
          continue
        }
        mailSubmissions.insert(requestID)
        let c = UNMutableNotificationContent()
        c.title = preferences.preview ? first.title : "New mail"
        c.subtitle = NotificationCategories.workspace("mail")
        c.body = "Open nohmi to view your inbox"
        c.categoryIdentifier = NotificationCategories.identifier("mail")
        if preferences.sound { c.sound = NotificationSound.softClick }
        c.userInfo = [
          "kind": "mail", "id": first.mailAccountID, "path": first.path,
          "serverUrl": first.server, "accountId": first.userID,
        ]
        let fire = AlertPlanner.afterQuietHours(
          max(first.fireAt, Date().addingTimeInterval(1)), preferences: preferences,
          calendar: s.calendar)
        c.userInfo["fireAt"] = fire.timeIntervalSince1970
        let request = UNNotificationRequest(
          identifier: requestID, content: c,
          trigger: UNTimeIntervalNotificationTrigger(
            timeInterval: max(1, fire.timeIntervalSinceNow), repeats: false))
        enqueue(request, ledgerID: requestID, fireAt: fire) { result in
          self.mailSubmissions.remove(requestID)
          if case .success = result {
            do { try outbox.markScheduled(ids, at: Date()) } catch {
              self.lastError = error.localizedDescription
            }
          }
        }
      }
    } catch { lastError = error.localizedDescription }
  }
  func test() throws {
    guard permission == "authorized" else {
      throw NativeError.message("Enable macOS notification permission first")
    }
    if preferences.sound { try NotificationSound.install() }
    lastError = nil
    let c = UNMutableNotificationContent()
    c.title = "nohmi test notification"
    c.body = "macOS delivered this test from nohmi."
    if preferences.sound { c.sound = NotificationSound.softClick }
    testNotificationStatus = "sending"
    testDeliveryQueue.enqueue(
      UNNotificationRequest(identifier: NotificationMaintenance.testIdentifier, content: c, trigger: nil)
    ) { result in
      switch result {
      case .success: self.testNotificationStatus = "accepted"
      case .failure:
        // The initiating test action owns its Sonner outcome, not the background error channel.
        self.testNotificationStatus = "failed"
      }
    }
  }
  func isCurrent(_ info: [AnyHashable: Any]) -> Bool {
    if info["activeReminder"] as? Bool == true {
      guard preferences.enabled, let server = info["serverUrl"] as? String, let account = info["accountId"] as? String,
        let kind = info["kind"] as? String, let id = info["id"] as? String, let due = info["occurrence"] as? String else { return false }
      let key = notificationID("\(server)|\(account)", kind, id, due)
      if !activeManagedIDs.contains(key) {
        guard let snapshot else { return false }
        return NotificationEligibility.isCurrent(info, snapshot: snapshot, preferences: preferences, now: Date())
      }
      return activeSources[key] == info["activeSourceRevision"] as? String
        && (kind == "task" ? preferences.tasks : preferences.reminders)
    }
    guard let snapshot else { return false }
    return NotificationEligibility.isCurrent(
      info, snapshot: snapshot, preferences: preferences, now: Date())
  }
  func userNotificationCenter(
    _ center: UNUserNotificationCenter, willPresent notification: UNNotification,
    withCompletionHandler completionHandler: @escaping (UNNotificationPresentationOptions) -> Void
  ) { completionHandler(activeShownIDs.contains(notification.request.identifier) ? [] : [.banner, .list, .sound]) }
  func userNotificationCenter(
    _ center: UNUserNotificationCenter, didReceive response: UNNotificationResponse,
    withCompletionHandler completionHandler: @escaping () -> Void
  ) {
    let responseGeneration = deferredResponses.generation
    DispatchQueue.main.async {
      defer { completionHandler() }
      guard responseGeneration == self.deferredResponses.generation else { return }
      if self.snapshot == nil {
        if self.deferredResponses.append(response) { self.onAction?(["action": "refresh"]) }
        return
      }
      let info = response.notification.request.content.userInfo
      guard self.preferences.enabled, self.isCurrent(info), let s = self.snapshot else {
        self.onAction?(["action": "open", "path": "/today"])
        return
      }
      let kind = info["kind"] as? String ?? ""
      let id = info["id"] as? String ?? ""
      if info["activeReminder"] as? Bool == true && response.actionIdentifier == "complete"
        && self.activeManagedIDs.contains(response.notification.request.identifier) {
        self.onActiveComplete?(info)
        return
      }
      switch response.actionIdentifier {
      case "complete" where ["task", "reminder"].contains(kind):
        self.onAction?([
          "action": "complete", "kind": kind, "id": id, "serverUrl": s.serverUrl,
          "accountId": s.accountId,
        ])
      case "snooze" where ["task", "reminder"].contains(kind):
        guard
          let c = response.notification.request.content.mutableCopy()
            as? UNMutableNotificationContent
        else { return }
        c.categoryIdentifier = NotificationCategories.identifier(kind)
        c.userInfo["snoozed"] = true
        let fire = AlertPlanner.afterQuietHours(
          Date().addingTimeInterval(600), preferences: self.preferences, calendar: s.calendar)
        c.userInfo["fireAt"] = fire.timeIntervalSince1970
        self.enqueue(
          UNNotificationRequest(
            identifier: response.notification.request.identifier + ".snooze", content: c,
            trigger: UNTimeIntervalNotificationTrigger(
              timeInterval: max(1, fire.timeIntervalSinceNow), repeats: false))
        )
      case "join":
        guard let event = s.events.first(where: { $0.id == id }),
          let url = validMeetingURL(event.conferenceUrl)
        else { return }
        self.onAction?([
          "action": "join", "url": url.absoluteString, "serverUrl": s.serverUrl,
          "accountId": s.accountId,
        ])
      case UNNotificationDismissActionIdentifier: break
      default: self.onAction?(["action": "open", "path": info["path"] as? String ?? "/today"])
      }
    }
  }
}

// Active and ordinary requests share one serialized delivery queue. Per-occurrence currency
// survives ordinary snapshot reconciliation but is revoked by source/account changes.
extension NotificationController {
  private func activeRequest(_ alert: PlannedAlert, item: ActiveReminderCandidate,
    inventory: ActiveReminderInventory, preferences p: NotificationPreferences, fire: Date) -> UNNotificationRequest {
    let content = UNMutableNotificationContent()
    content.title = alert.title; content.body = alert.body
    content.subtitle = NotificationCategories.workspace("active-reminder")
    content.categoryIdentifier = NotificationCategories.identifier("active-reminder")
    if p.sound { content.sound = NotificationSound.softClick }
    content.userInfo = ["kind": item.kind, "id": item.id, "path": alert.path, "serverUrl": inventory.serverUrl,
      "accountId": inventory.accountId, "occurrence": item.dueAt, "fireAt": fire.timeIntervalSince1970,
      "activeReminder": true, "activeSourceRevision": item.sourceRevision]
    return UNNotificationRequest(identifier: alert.identifier, content: content,
      trigger: UNTimeIntervalNotificationTrigger(timeInterval: max(1, fire.timeIntervalSinceNow), repeats: false))
  }
  func ensureActiveOrdinary(_ alert: PlannedAlert, item: ActiveReminderCandidate, inventory: ActiveReminderInventory, preferences p: NotificationPreferences) {
    let id = alert.identifier
    ordinaryHandoffs[id] = nil
    activeManagedIDs.insert(id); activeSources[id] = item.sourceRevision
    guard !activeOwnershipIDs.contains(id), alert.fireAt > Date() else { return }
    let signature = "\(item.sourceRevision)|\(alert.title)|\(p.sound)|\(p.preview)|\(alert.fireAt.timeIntervalSince1970)"
    guard activeSignatures[id] != signature else { return }
    activeSignatures[id] = signature
    let epoch = activeEpoch
    deliveryQueue.enqueue(activeRequest(alert, item: item, inventory: inventory, preferences: p, fire: alert.fireAt),
      currency: { [weak self] in self?.activeEpoch == epoch && self?.activeManagedIDs.contains(id) == true && self?.activeSources[id] == item.sourceRevision }) { [weak self] result in
        guard let self else { return }
        if case .success = result { self.ledger[id] = alert.fireAt.timeIntervalSince1970; self.persist() }
        else { self.activeSignatures[id] = nil; self.lastError = "An active reminder system notification could not be scheduled." }
      }
  }
  func takeActiveOwnership(_ id: String) { activeManagedIDs.insert(id); activeOwnershipIDs.insert(id) }
  func prepareActiveFallback(_ alert: PlannedAlert, item: ActiveReminderCandidate, inventory: ActiveReminderInventory,
    preferences p: NotificationPreferences, completion: @escaping (Result<Void, Error>) -> Void) {
    let id = alert.identifier
    takeActiveOwnership(id); activeSources[id] = item.sourceRevision
    let epoch = activeEpoch
    deliveryQueue.enqueue(activeRequest(alert, item: item, inventory: inventory, preferences: p, fire: alert.fireAt.addingTimeInterval(5)),
      currency: { [weak self] in self?.activeEpoch == epoch && self?.activeOwnershipIDs.contains(id) == true && self?.activeSources[id] == item.sourceRevision }, completion: completion)
  }
  func finishActivePresentation(_ id: String) {
    activeShownIDs.insert(id)
    center.removePendingNotificationRequests(withIdentifiers: [id])
    ledger[id] = Date().timeIntervalSince1970; persist()
    if let snapshot { reconcile(snapshot, preferences: preferences) }
  }
  func retireActiveOccurrence(_ id: String) {
    ordinaryHandoffs[id] = nil
    guard activeManagedIDs.contains(id) || activeOwnershipIDs.contains(id) else { return }
    activeManagedIDs.remove(id); activeOwnershipIDs.remove(id); activeShownIDs.remove(id)
    activeSources[id] = nil; activeSignatures[id] = nil
    deliveryQueue.invalidate()
    center.removePendingNotificationRequests(withIdentifiers: [id])
    center.removeDeliveredNotifications(withIdentifiers: [id])
  }
  func handoffActiveOrdinary(_ alert: PlannedAlert, item: ActiveReminderCandidate,
    inventory: ActiveReminderInventory, preferences p: NotificationPreferences) {
    let id = alert.identifier
    let wasShown = activeShownIDs.contains(id)
    let token = UUID(); let epoch = activeEpoch; let policy = handoffPolicy.generation
    ordinaryHandoffs[id] = token
    activeManagedIDs.remove(id); activeOwnershipIDs.remove(id); activeShownIDs.remove(id)
    activeSources[id] = nil; activeSignatures[id] = nil
    // Drain revoked active submissions first: their stale completion is allowed to remove
    // its old request, and must finish before ordinary delivery replaces that identifier.
    Task { @MainActor in
      await deliveryQueue.drain()
      center.getDeliveredNotifications { delivered in
        DispatchQueue.main.async {
          guard self.activeEpoch == epoch, self.ordinaryHandoffs[id] == token,
            self.handoffPolicy.generation == policy else { return }
          // A past occurrence already shown as a card or delivered by the OS needs no
          // second banner. Otherwise restore immediately, even if its old ledger says due.
          guard alert.fireAt > Date() || (!wasShown && !delivered.contains { $0.request.identifier == id }) else { return }
          let request = self.activeRequest(alert, item: item, inventory: inventory, preferences: p, fire: max(Date(), alert.fireAt))
          guard let content = request.content.mutableCopy() as? UNMutableNotificationContent else { return }
          content.categoryIdentifier = NotificationCategories.identifier(item.kind)
          content.userInfo.removeValue(forKey: "activeReminder")
          content.userInfo.removeValue(forKey: "activeSourceRevision")
          self.deliveryQueue.enqueue(UNNotificationRequest(identifier: id, content: content, trigger: request.trigger),
            currency: { [weak self] in self?.activeEpoch == epoch && self?.ordinaryHandoffs[id] == token && self?.handoffPolicy.generation == policy }) { result in
              if case .success = result { self.ledger[id] = alert.fireAt.timeIntervalSince1970; self.persist() }
              else { self.lastError = "Ordinary reminder delivery could not be restored." }
            }
        }
      }
    }
  }
  func restoreActiveOrdinary(_ alert: PlannedAlert, item: ActiveReminderCandidate, inventory: ActiveReminderInventory, preferences p: NotificationPreferences) {
    activeOwnershipIDs.remove(alert.identifier); activeSignatures[alert.identifier] = nil
    let epoch = activeEpoch
    deliveryQueue.enqueue(activeRequest(alert, item: item, inventory: inventory, preferences: p, fire: max(Date(), alert.fireAt)),
      currency: { [weak self] in self?.activeEpoch == epoch && self?.activeManagedIDs.contains(alert.identifier) == true && self?.activeSources[alert.identifier] == item.sourceRevision }) { [weak self] result in
        if case .failure = result { self?.lastError = "Ordinary reminder delivery could not be restored." }
      }
  }
}
