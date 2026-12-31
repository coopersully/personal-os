import AppKit
import Carbon
import Foundation
import ServiceManagement

private var hostCallback: (@convention(c) (UnsafePointer<CChar>?) -> Void)?
func petShouldBeVisible(enabled: Bool, hasSnapshot _: Bool) -> Bool { enabled }
@_cdecl("personal_os_native_set_callback")
public func personalOsNativeSetCallback(
  _ callback: @escaping @convention(c) (UnsafePointer<CChar>?) -> Void
) { hostCallback = callback }
@_cdecl("personal_os_native_dispatch")
public func personalOsNativeDispatch(_ request: UnsafePointer<CChar>) -> UnsafeMutablePointer<CChar>? {
  do {
    let data = Data(String(cString: request).utf8)
    guard data.count <= 1024 * 1024,
      let object = try JSONSerialization.jsonObject(with: data) as? [String: Any]
    else { throw NativeError.message("Invalid native request") }
    let result = try Thread.isMainThread
      ? NativeCompanion.shared.dispatch(object)
      : dispatchPrivateStorage(object)
    return strdup(
      String(decoding: try JSONSerialization.data(withJSONObject: result), as: UTF8.self))
  } catch {
    let result: [String: Any] = ["ok": false, "error": error.localizedDescription]
    return strdup(
      String(
        decoding: (try? JSONSerialization.data(withJSONObject: result))
          ?? Data("{\"ok\":false}".utf8), as: UTF8.self))
  }
}

// Only the serialized storage worker may enter this path. Keep AppKit and
// NativeCompanion initialization on the main thread even on invalid requests.
private func dispatchPrivateStorage(_ object: [String: Any]) throws -> [String: Any] {
  func string(_ key: String) throws -> String {
    guard let value = object[key] as? String else { throw NativeError.message("Missing \(key)") }
    return value
  }
  switch object["op"] as? String {
  case "ritual_bind_account":
    let server = try string("serverUrl")
    guard let token = try SessionKeychain.get(server) else {
      throw NativeError.message("Sign in to use rituals.")
    }
    try RitualStore.write(
      "session|\(server)", ritualSessionBinding(account: string("accountId"), token: token))
    return ["ok": true]
  case "ritual_restore_account":
    let server = try string("serverUrl")
    let account = try ritualBoundAccount(
      RitualStore.read("session|\(server)"), token: SessionKeychain.get(server))
    return ["ok": true, "accountId": account as Any? ?? NSNull()]
  case "ritual_store_delete":
    try RitualStore.delete(string("identity"))
    return ["ok": true]
  case "ritual_store_read": return ["ok": true, "value": try RitualStore.read(string("identity"))]
  case "ritual_store_write":
    guard let value = object["value"] as? [String: Any] else {
      throw NativeError.message("Missing ritual storage")
    }
    try RitualStore.write(string("identity"), value)
    return ["ok": true]
  case "keychain_get":
    return [
      "ok": true, "value": try SessionKeychain.get(string("serverUrl")) as Any? ?? NSNull(),
    ]
  case "keychain_set":
    try SessionKeychain.set(string("serverUrl"), value: string("value"))
    return ["ok": true]
  case "keychain_delete":
    try SessionKeychain.delete(string("serverUrl"))
    try RitualStore.delete("session|\(string("serverUrl"))")
    return ["ok": true]
  default: throw NativeError.message("Not a private storage operation")
  }
}

final class NativeCompanion {
  static let shared = NativeCompanion()
  private let notifications: NotificationController
  private let pet = PetController()
  private let macActivity = MacActivityMonitor()
  private let activePanel = ActiveReminderPanelController()
  private lazy var activeReminders = ActiveReminderRouter(notifications: notifications, presenter: activePanel,
    activity: { [weak self] in self?.macActivity.sample() ?? MacActivityState(isActive: false, isAvailable: false, shouldHide: true) },
    makeStore: { owner in
      let identity = recordIdentity(owner)
      let root = try FileManager.default.url(for: .applicationSupportDirectory, in: .userDomainMask, appropriateFor: nil, create: true)
        .appendingPathComponent("personal-os/active-reminders", isDirectory: true)
      return try ActiveReminderStore(url: root.appendingPathComponent("\(nativeFingerprint(identity)).json"), identity: identity)
    })
  private var settings: NativeSettings?
  private var snapshot: NativeSnapshot?
  private var appearance = PetAppearanceState()
  private var loginError: String?
  private var widgetError: String?
  private let launchedAtLogin =
    NSAppleEventManager.shared().currentAppleEvent?
    .paramDescriptor(forKeyword: keyAEPropData)?.enumCodeValue == keyAELaunchedAsLogInItem
  private var wakeObservers: [NSObjectProtocol] = []
  private var lastFocusRefresh = Date.distantPast
  private var menuDeadline: Timer?
  private var todayMenuSequence: UInt64 = 0
  init() {
    NativePreference.migrate(in: .standard)
    notifications = NotificationController()
    notifications.onAction = Self.emit
    activeReminders.action = Self.emit
    notifications.onActiveComplete = { [weak self] info in self?.activeReminders.notificationComplete(info) }
    pet.action = Self.emit
    for name in [NSWorkspace.didWakeNotification, NSWorkspace.sessionDidBecomeActiveNotification] {
      wakeObservers.append(
        NSWorkspace.shared.notificationCenter.addObserver(forName: name, object: nil, queue: .main)
        { [weak self] _ in
          self?.publishTodayMenu()
          Self.emit(["action": "refresh"])
        })
    }
    // Bringing nohmi forward refreshes the briefing, at most every 30 seconds.
    wakeObservers.append(
      NotificationCenter.default.addObserver(
        forName: NSApplication.didBecomeActiveNotification, object: nil, queue: .main
      ) { [weak self] _ in
        guard let self, Date().timeIntervalSince(self.lastFocusRefresh) > 30 else { return }
        self.lastFocusRefresh = Date()
        Self.emit(["action": "refresh"])
      })
  }
  /// The host renders this into the menu bar item: count, briefing rows and coverage.
  private func publishTodayMenu() {
    // The same gate as the widget snapshot's `financesVisible`, so the two never disagree.
    let financesVisible =
      settings.map { NativeSnapshot.financesVisible(in: $0.ambientWorkspaces) } ?? false
    menuDeadline?.invalidate()
    menuDeadline = nil
    let now = Date()
    var glance = snapshot?.briefing(at: now)
    if !financesVisible { glance = glance?.hidingFinances() }
    if settings?.ambientWorkspaces.contains("calendar") != true { glance?.nextEvent = nil }
    if let deadline = glance?.nextUpdate(after: now) {
      let timer = Timer(fire: deadline, interval: 0, repeats: false) { [weak self] _ in
        self?.publishTodayMenu()
      }
      RunLoop.main.add(timer, forMode: .common)
      menuDeadline = timer
    }
    let model = TodayMenuModel.make(
      glance: glance, hostStale: snapshot?.glanceStale ?? true, now: now)
    // Updates reach the host as separate tasks; the sequence lets it drop one that lands late.
    todayMenuSequence += 1
    var menu = model.json
    menu["serverUrl"] = snapshot?.serverUrl
    menu["accountId"] = snapshot?.accountId
    Self.emit(["action": "today_menu", "sequence": todayMenuSequence, "menu": menu])
  }
  static func emit(_ action: [String: Any]) {
    guard let data = try? JSONSerialization.data(withJSONObject: action),
      let string = String(data: data, encoding: .utf8)
    else { return }
    string.withCString { hostCallback?($0) }
  }
  func status() -> [String: Any] {
    notifications.refreshPermission()
    let registration = SMAppService.mainApp.status
    let state: String
    switch registration {
    case .enabled: state = "enabled"
    case .requiresApproval: state = "requiresApproval"
    case .notRegistered: state = "notRegistered"
    case .notFound: state = "notFound"
    @unknown default: state = "unknown"
    }
    var result: [String: Any] = [
      "ok": true, "accessibilityPermission": PetDock.authorized,
      "activeRemindersActive": activeReminders.isActive,
      "activeRemindersAvailable": macActivity.sample().isAvailable,
      "focusAvailable": ActiveReminderFocus.isAvailable,
      "focusUnavailableReason": ActiveReminderFocus.unavailableReason,
      "focusPermission": ActiveReminderFocus.permission,
      "focusStatus": ActiveReminderFocus.status,
      "focusPermissionPending": ActiveReminderFocus.requestPending,
      "activeRemindersError": activeReminders.lastError ?? "",
      "displays": NSScreen.screens.enumerated().map { index, screen in
        ["id": PetDisplays.id(screen), "label": screen.localizedName, "isPrimary": index == 0] as [String: Any]
      },
      "dockGeometryAvailable": PetDock.shared.frame().map { rect in
        NSScreen.screens.contains {
          PetDock.resolve(rect, screen: $0.frame, desktopTop: NSScreen.screens.first?.frame.maxY ?? 0) != nil
        }
      } ?? false,
      "notificationPermission": notifications.permission,
      "notificationPermissionPending": notifications.permissionPending,
      "testNotificationStatus": notifications.testNotificationStatus,
      "notificationAlertsAvailable": notifications.alertAvailable,
      "notificationSoundsAvailable": notifications.soundAvailable,
      "launchAtLogin": registration == .enabled, "loginStatus": state,
      "widgetsAvailable": SharedSnapshotStore.container != nil,
      "launchedAtLogin": launchedAtLogin,
    ]
    if let error = loginError ?? notifications.lastError { result["error"] = error }
    if let widgetError { result["widgetError"] = widgetError }
    return result
  }
  func clear(preservingColdResponses: Bool = false) {
    activeReminders.clear()
    appearance.clear()
    pet.clearOverlay()
    RitualBackdrop.shared.hide()
    snapshot = nil
    Self.emit(["action": "pet_clear"])
    notifications.clear(preservingColdResponses: preservingColdResponses)
    SharedSnapshotStore.clear()
    UserDefaults.standard.removeObject(forKey: NativePreference.identityFingerprint.key)
    if let settings { pet.configure(settings) }
    publishTodayMenu()
  }
  func dispatch(_ object: [String: Any]) throws -> [String: Any] {
    guard let op = object["op"] as? String else {
      throw NativeError.message("Missing native operation")
    }
    func string(_ key: String) throws -> String {
      guard let value = object[key] as? String else { throw NativeError.message("Missing \(key)") }
      return value
    }
    switch op {
    case "startup_launch_mode":
      return ["ok": true, "launchedAtLogin": launchedAtLogin]
    case "ritual_style_checklist":
      let prepared = RitualBackdrop.shared.styleChecklist(windowAddress: (object["windowAddress"] as? NSNumber)?.uint64Value, prepare: object["prepare"] as? Bool == true, animate: object["animate"] as? Bool == true, kind: object["kind"] as? String ?? "morning", expand: object["expanded"] as? Bool); return ["ok":true,"prepared":prepared,"expanded":RitualBackdrop.shared.expanded]
    case "ritual_fade_out":
      return ["ok":true,"durationMs":RitualBackdrop.shared.fadeOut()]
    case "ritual_backdrop":
      if object["visible"] as? Bool == true {return ["ok":true,"visible":RitualBackdrop.shared.present(kind: object["kind"] as? String ?? "morning")]}
      RitualBackdrop.shared.hide();return ["ok":true,"visible":false]
    case "wallpaper_prepare": return try WallpaperController.prepare(object)
    case "wallpaper_apply": return try WallpaperController.apply(object)
    case "pet_dismiss_for_navigation":
      pet.dismissForNavigation()
      return ["ok": true]
    case "pet_appearance_session":
      return ["accepted": appearance.session != nil && appearance.session == object["sessionId"] as? String]
    case "begin_pet_appearance":
      guard let settings else { throw NativeError.message("Desktop settings are unavailable") }
      let session = UUID().uuidString
      appearance.begin(session)
      pet.configure(settings)
      return ["sessionId": session]
    case "preview_pet_appearance":
      guard let session = object["sessionId"] as? String,
        let revision = object["revision"] as? Int, revision > 0,
        let color = object["color"] as? String, color.range(of: "^#[0-9A-Fa-f]{6}$", options: .regularExpression) != nil,
        let scale = object["scale"] as? Double, scale.isFinite, (0.5...2).contains(scale)
      else { throw NativeError.message("Invalid pet appearance") }
      let accepted = appearance.accept(session: session, revision: revision)
      if accepted { pet.previewAppearance(color: color, scale: scale) }
      return ["accepted": accepted, "revision": revision]
    case "finish_pet_appearance":
      guard let session = object["sessionId"] as? String, let revision = object["revision"] as? Int else {
        throw NativeError.message("Invalid appearance session")
      }
      appearance.finish(session: session, revision: revision)
      if !appearance.active, let settings { pet.configure(settings) }
      return ["ok": true]
    case "configure":
      guard let raw = object["settings"] else { throw NativeError.message("Missing settings") }
      var s = try JSONDecoder().decode(
        NativeSettings.self, from: JSONSerialization.data(withJSONObject: raw))
      s.serverUrl = try canonicalOrigin(s.serverUrl)
      let serverFingerprint = nativeFingerprint(s.serverUrl)
      if UserDefaults.standard.string(forKey: NativePreference.serverFingerprint.key) != serverFingerprint {
        clear(preservingColdResponses: settings == nil && snapshot == nil)
      }
      UserDefaults.standard.set(serverFingerprint, forKey: NativePreference.serverFingerprint.key)
      let enablingNotifications = s.notifications.enabled && settings?.notifications.enabled == false
      settings = s
      if enablingNotifications { notifications.requestPermission() }
      let actual = SMAppService.mainApp.status
      do {
        if s.launchAtLogin, actual != .enabled && actual != .requiresApproval {
          try SMAppService.mainApp.register()
          if SMAppService.mainApp.status == .requiresApproval {
            SMAppService.openSystemSettingsLoginItems()
          }
        }
        if !s.launchAtLogin, actual == .enabled || actual == .requiresApproval {
          try SMAppService.mainApp.unregister()
        }
        loginError = nil
      } catch { loginError = error.localizedDescription }
      var visibleSettings = s
      visibleSettings.petEnabled = petShouldBeVisible(
        enabled: s.petEnabled, hasSnapshot: snapshot != nil)
      pet.configure(visibleSettings, preserveAppearance: appearance.active)
      activeReminders.configureInteractions(s.activeCardInteractions ?? ActiveReminderInteractions())
      activeReminders.configure(preferences: s.notifications, calendar: snapshot?.calendar ?? .current, enabled: s.activeRemindersEnabled ?? true)
      if let snapshot {
        publish(snapshot)
      } else if let previous = SharedSnapshotStore.read(),
        previous.financesVisible == true && !s.ambientWorkspaces.contains("finances")
          || previous.tasksVisible == true && !s.ambientWorkspaces.contains("tasks")
          || !Set(previous.visibleWorkspaces ?? []).isSubset(of: s.ambientWorkspaces)
      {
        // Settings can change before the first refresh after launch.
        do {
          try SharedSnapshotStore.write(
            previous, workspaces: s.ambientWorkspaces)
        } catch { SharedSnapshotStore.clear() }
      }
      return status()
    case "active_reminders_snapshot":
      guard let raw = object["inventory"], let settings, let snapshot else { throw NativeError.message("Sign in before publishing active reminders.") }
      var inventory = try JSONDecoder().decode(ActiveReminderInventory.self, from: JSONSerialization.data(withJSONObject: raw))
      inventory.serverUrl = try canonicalOrigin(inventory.serverUrl)
      guard inventory.serverUrl == settings.serverUrl, inventory.accountId == snapshot.accountId else { throw NativeError.message("Invalid active reminder account.") }
      do { try activeReminders.ingest(inventory) } catch { activeReminders.lastError = "Active reminders could not be restored. System notifications remain enabled."; throw error }
      return ["ok": true]
    case "active_reminder_action_result":
      activeReminders.actionResult(object)
      return ["ok": true]
    case "active_reminders_error":
      activeReminders.lastError = "Active reminders could not refresh. Check your connection."
      return ["ok": true]
    case "active_reminders_clear":
      activeReminders.clear()
      return ["ok": true]
    case "snapshot":
      guard let raw = object["snapshot"], let settings else {
        throw NativeError.message("Configure before publishing a snapshot")
      }
      var s = try JSONDecoder().decode(
        NativeSnapshot.self, from: JSONSerialization.data(withJSONObject: raw))
      s.serverUrl = try canonicalOrigin(s.serverUrl)
      guard s.schemaVersion == 1, s.serverUrl == settings.serverUrl, !s.accountId.isEmpty,
        TimeZone(identifier: s.timeZone) != nil
      else { throw NativeError.message("Invalid snapshot identity, version or timezone") }
      let identityFingerprint = nativeFingerprint(s.identity)
      if UserDefaults.standard.string(forKey: NativePreference.identityFingerprint.key)
        != identityFingerprint
      {
        clear(preservingColdResponses: snapshot == nil)
      }
      UserDefaults.standard.set(identityFingerprint, forKey: NativePreference.identityFingerprint.key)
      snapshot = s
      pet.configure(settings, preserveAppearance: appearance.active)
      publish(s)
      Self.emit(["action": "pet_snapshot_changed"])
      Self.emit(["action": "active_reminders_refresh"])
      return ["ok": true, "widgetsAvailable": SharedSnapshotStore.container != nil]
    case "clear":
      clear()
      return ["ok": true]
    case "status": return status()
    case "request_accessibility_permission":
      try PetDock.requestAccess()
      return ["ok": true]
    case "request_focus_permission":
      try ActiveReminderFocus.requestAuthorization()
      return ["ok": true, "requestPending": ActiveReminderFocus.requestPending]
    case "request_notification_permission":
      notifications.requestPermission()
      return ["ok": true, "requestPending": true]
    case "test_notification":
      try notifications.test()
      return ["ok": true, "scheduled": true]
    case "preview_pet_scale":
      guard let scale = object["scale"] as? Double, scale.isFinite, (0.5...2).contains(scale)
      else { throw NativeError.message("Choose a pet scale between 50% and 200%.") }
      pet.previewScale(scale)
      return ["ok": true]
    case "reset_pet_position":
      pet.resetPosition()
      return ["ok": true]
    case "pet_prepare_overlay", "pet_ready_overlay", "pet_toggle_overlay":
      guard let address = (object["windowAddress"] as? NSNumber)?.uint64Value else { throw NativeError.message("Missing quick-access window") }
      if op == "pet_prepare_overlay" { try pet.prepareOverlay(windowAddress: address) }
      else if op == "pet_ready_overlay" { try pet.readyOverlay(windowAddress: address) }
      else { try pet.toggleOverlay(windowAddress: address) }
      return ["ok": true]
    case "pet_close_overlay":
      pet.closeOverlay(immediately: object["immediately"] as? Bool == true)
      return ["ok": true]
    case "pet_prepare_drag":
      pet.prepareDrag()
      return ["ok": true]
    case "pet_presentation":
      return pet.presentationState
    case "pet_acknowledge":
      pet.acknowledgeCompletion()
      return ["ok": true]
    case "pet_pin":
      guard let pinned = object["pinned"] as? Bool else { throw NativeError.message("Invalid pin state") }
      pet.setPinned(pinned)
      return pet.presentationState
    case "pet_resize":
      if let edge = object["edge"] as? String {
        pet.prepareResize(edge: edge)
      } else {
        guard let dw = object["dw"] as? Double, let dh = object["dh"] as? Double,
          dw.isFinite, dh.isFinite, abs(dw) <= 100, abs(dh) <= 100 else { throw NativeError.message("Invalid resize") }
        pet.resizeOverlay(dw: dw, dh: dh)
      }
      return ["ok": true]
    case "pet_move_overlay":
      guard let dx = object["dx"] as? Double, let dy = object["dy"] as? Double,
            dx.isFinite, dy.isFinite, abs(dx) <= 100, abs(dy) <= 100 else {
        throw NativeError.message("Invalid quick-access movement")
      }
      pet.moveOverlay(dx: dx, dy: dy)
      return ["ok": true]
    case "pet_ritual_dates":
      guard let definitions = object["definitions"] as? [[String: Any]], definitions.count <= 20 else { throw NativeError.message("Invalid ritual definitions") }
      var dates: [String: String] = [:]
      for definition in definitions {
        guard let id = definition["id"] as? String, let zone = definition["timeZone"] as? String else { throw NativeError.message("Invalid ritual timezone") }
        dates[id] = try PetContentWindow.make("today", timeZone: zone, now: Date()).json["throughDate"] as? String
      }
      return dates
    case "pet_content_ranges":
      guard let snapshot, let settings else { throw NativeError.message("Quick access is waiting for your account") }
      let now = Date()
      return ["tasks": try PetContentWindow.make(settings.petTaskWindow ?? "today", timeZone: snapshot.timeZone, now: now).json,
        "reminders": try PetContentWindow.make(settings.petReminderWindow ?? "today", timeZone: snapshot.timeZone, now: now).json,
        "finances": try PetContentWindow.make(settings.petFinanceWindow ?? "month", timeZone: snapshot.timeZone, now: now).json]
    case "pet_snapshot":
      guard let snapshot, let settings else { return ["ok": true, "snapshot": NSNull(), "workspaces": []] }
      let filtered = snapshot.filtered(workspaces: settings.petWorkspaces)
      guard var value = try JSONSerialization.jsonObject(with: JSONEncoder().encode(filtered)) as? [String: Any] else {
        throw NativeError.message("Could not read quick access.")
      }
      value["tasks"] = try JSONSerialization.jsonObject(with: JSONEncoder().encode(filtered.dueToday(filtered.tasks, now: Date()) + filtered.overdue(filtered.tasks, now: Date())))
      value["reminders"] = try JSONSerialization.jsonObject(with: JSONEncoder().encode(filtered.dueToday(filtered.reminders, now: Date()) + filtered.overdue(filtered.reminders, now: Date())))
      value["events"] = try JSONSerialization.jsonObject(with: JSONEncoder().encode(filtered.todayEvents(now: Date())))
      return ["ok": true, "snapshot": value, "workspaces": settings.petWorkspaces]
    case "quick_access":
      pet.quickAccess()
      return ["ok": true]
    case "open_login_settings":
      SMAppService.openSystemSettingsLoginItems()
      return ["ok": true]
    case "open_notification_settings":
      guard
        let url = URL(
          string: "x-apple.systempreferences:com.apple.Notifications-Settings.extension"),
        NSWorkspace.shared.open(url)
      else { throw NativeError.message("Could not open macOS notification settings") }
      return ["ok": true]
    case "mail":
      let path = try string("path")
      guard path.hasPrefix("/mail"), !path.hasPrefix("//"), !path.contains("\\") else {
        throw NativeError.message("Invalid mail route")
      }
      try notifications.mail(
        id: string("id"), title: string("title"), path: path, accountID: string("accountId"),
        userID: string("userId"), server: canonicalOrigin(string("serverUrl")))
      return ["ok": true]
    default: throw NativeError.message("Unknown native operation")
    }
  }
  private func publish(_ s: NativeSnapshot) {
    guard let settings else { return }
    // The menu bar is not a lock-screen surface: it shows titles from every workspace except
    // Finances, which follows financesVisible.
    publishTodayMenu()
    notifications.reconcile(s, preferences: settings.notifications)
    activeReminders.configureInteractions(settings.activeCardInteractions ?? ActiveReminderInteractions())
    activeReminders.configure(preferences: settings.notifications, calendar: s.calendar, enabled: settings.activeRemindersEnabled ?? true)
    do {
      try SharedSnapshotStore.write(
        s, workspaces: settings.ambientWorkspaces)
      widgetError = nil
    } catch {
      // What was published before may include a workspace that is off now.
      if !Set(["finances", "tasks"]).isSubset(of: settings.ambientWorkspaces) {
        SharedSnapshotStore.clear()
      }
      widgetError = error.localizedDescription
    }
  }
}
