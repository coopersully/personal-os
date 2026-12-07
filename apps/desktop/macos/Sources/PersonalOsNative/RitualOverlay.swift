import AppKit
import Foundation
import QuartzCore

func ritualDate(_ value: Any?) -> Date? {
 guard let string=value as? String else { return nil }
 let formatter=ISO8601DateFormatter();formatter.formatOptions=[.withInternetDateTime,.withFractionalSeconds]
 if let date=formatter.date(from:string) {return date}
 formatter.formatOptions=[.withInternetDateTime];return formatter.date(from:string)
}
func ritualShouldPresent(_ current:[String:Any],now:Date,locked:Bool)->Bool {
 guard !locked,current["status"] as? String == "pending",let due=ritualDate(current["dueAt"]),let expiry=ritualDate(current["expiresAt"]),due<=now,now<expiry else {return false}
 if let snooze=ritualDate(current["snoozedUntil"]),now<snooze {return false}
 return true
}
// macOS omits CGSSessionScreenIsLocked in a normal unlocked console session.
// Require the positive public session flags; nil/partial dictionaries and malformed
// lock values are unavailable, never permission to display private content.
func ritualSessionIsUnlocked(_ session: [String: Any]?) -> Bool {
 guard let session,
       session[kCGSessionOnConsoleKey as String] as? Bool == true,
       session[kCGSessionLoginDoneKey as String] as? Bool == true else { return false }
 if let value = session["CGSSessionScreenIsLocked"] {
  guard let locked = value as? Bool else { return false }
  return !locked
 }
 return true
}
struct RitualDisplay: Equatable {
 let id: UInt32
 let frame: NSRect
 let scale: CGFloat
 /// The area outside the menu bar and Dock; nil falls back to the full frame.
 var visibleFrame: NSRect? = nil
}

// AppKit lists the menu-bar/primary display first, independently of the key window.
func ritualConnectedDisplays() -> [RitualDisplay] {
 NSScreen.screens.compactMap { screen in
  guard let id = screen.deviceDescription[NSDeviceDescriptionKey("NSScreenNumber")] as? NSNumber else { return nil }
  return RitualDisplay(id: id.uint32Value, frame: screen.frame, scale: screen.backingScaleFactor,
                       visibleFrame: screen.visibleFrame)
 }
}

// A due ritual never covers the screen (NOH-59). It rests as a small card in the lower-right
// corner of the primary display and grows into the checklist only when the person opens it.
let ritualCardLevel = NSWindow.Level.floating
let ritualRestingSize = NSSize(width: 340, height: 176)
let ritualExpandedSize = NSSize(width: 560, height: 760)
let ritualCardMargin: CGFloat = 24

/// Point geometry for the ritual window on one display: resting in the corner, or opened and centred.
func ritualCardFrame(on display: RitualDisplay, expanded: Bool) -> NSRect {
 let area = display.visibleFrame ?? display.frame
 let room = NSSize(width: max(1, area.width - ritualCardMargin * 2), height: max(1, area.height - ritualCardMargin * 2))
 if expanded {
  let size = NSSize(width: min(ritualExpandedSize.width, room.width), height: min(ritualExpandedSize.height, room.height))
  return NSRect(x: (area.midX - size.width / 2).rounded(), y: (area.midY - size.height / 2).rounded(),
                width: size.width, height: size.height)
 }
 let size = NSSize(width: min(ritualRestingSize.width, room.width), height: min(ritualRestingSize.height, room.height))
 return NSRect(x: area.maxX - ritualCardMargin - size.width, y: area.minY + ritualCardMargin,
               width: size.width, height: size.height)
}

final class RitualBackdrop {
 static let shared = RitualBackdrop()
 private var activeKind: String?
 private var fading = false
 private var reconciling = false
 private(set) var expanded = false
 private weak var checklist: NSWindow?
 private var introSound: NSSound?
 private var removeObservers: [() -> Void] = []
 private let displays: () -> [RitualDisplay]
 private let sessionUnlocked: () -> Bool
 private let orderFront: (NSWindow) -> Void
 private(set) var locked = false

 init(displays: @escaping () -> [RitualDisplay] = ritualConnectedDisplays,
      sessionUnlocked: @escaping () -> Bool = { ritualSessionIsUnlocked(CGSessionCopyCurrentDictionary() as? [String: Any]) },
      orderFront: @escaping (NSWindow) -> Void = { $0.orderFrontRegardless() },
      notifications: NotificationCenter = .default) {
  self.displays = displays
  self.sessionUnlocked = sessionUnlocked
  self.orderFront = orderFront
  for name in ["com.apple.screenIsLocked", "com.apple.screenIsUnlocked"] {
   observe(DistributedNotificationCenter.default(), name: NSNotification.Name(name)) { [weak self] notification in
    self?.locked = notification.name.rawValue == "com.apple.screenIsLocked"
    if self?.locked == true { self?.hide() }
    NativeCompanion.emit(["action": "ritual_refresh"])
   }
  }
  observe(NSWorkspace.shared.notificationCenter, name: NSWorkspace.sessionDidResignActiveNotification) { [weak self] _ in
   self?.locked = true; self?.hide(); NativeCompanion.emit(["action": "ritual_refresh"])
  }
  observe(NSWorkspace.shared.notificationCenter, name: NSWorkspace.sessionDidBecomeActiveNotification) { [weak self] _ in
   self?.locked = false; NativeCompanion.emit(["action": "ritual_refresh"])
  }
  observe(notifications, name: NSApplication.didChangeScreenParametersNotification) { [weak self] _ in
   self?.reconcileDisplays()
  }
  // Keep the card on screen when its display changes scale or disappears.
  for name in [NSWindow.didChangeScreenNotification, NSWindow.didChangeBackingPropertiesNotification] {
   observe(notifications, name: name) { [weak self] notification in
    guard let self, let window = notification.object as? NSWindow, window === self.checklist else { return }
    self.reconcileDisplays()
   }
  }
 }
 private func observe(_ centre: NotificationCenter, name: Notification.Name,
                      using block: @escaping (Notification) -> Void) {
  let token = centre.addObserver(forName: name, object: nil, queue: .main, using: block)
  removeObservers.append { centre.removeObserver(token) }
 }
 deinit { for remove in removeObservers { remove() } }

 private func reconcileDisplays() {
  guard !reconciling, !fading, activeKind != nil else { return }
  if !styleChecklist() { hide(); NativeCompanion.emit(["action": "ritual_refresh"]) }
 }
 func hide() {
  activeKind = nil; fading = false; expanded = false
  checklist?.orderOut(nil)
  introSound?.stop(); introSound = nil
  checklist = nil
 }
 /// Places the ritual window as a resting card, or opened when `expand` says so. It never fills a display.
 @discardableResult
 func styleChecklist(windowAddress: UInt64? = nil, prepare: Bool = false, animate: Bool = false,
                     kind: String = "morning", expand: Bool? = nil) -> Bool {
  if let windowAddress {
   // Bind the exact current Tauri window. A new checklist always starts as the resting card.
   checklist = NSApp.windows.first {
    UInt64(UInt(bitPattern: Unmanaged.passUnretained($0).toOpaque())) == windowAddress
   }
   expanded = false
  }
  guard !locked, sessionUnlocked(), let window = checklist, let primary = displays().first else {
   hide()
   return false
  }
  if let expand { expanded = expand }
  let wasReconciling = reconciling
  reconciling = true
  defer { reconciling = wasReconciling }
  let frame = ritualCardFrame(on: primary, expanded: expanded)
  if window.frame != frame { window.setFrame(frame, display: true, animate: false) }
  window.level = ritualCardLevel
  window.collectionBehavior = [.canJoinAllSpaces, .fullScreenAuxiliary]
  window.isOpaque = false
  window.backgroundColor = .clear
  window.hasShadow = true
  window.isMovableByWindowBackground = false
  window.contentView?.wantsLayer = true
  window.contentView?.layer?.cornerRadius = 14
  window.contentView?.layer?.masksToBounds = true
  if prepare { window.alphaValue = 0 }
  if animate {
   orderFront(window)
   introSound?.stop()
   let name = kind == "night" ? "ritual-night-intro" : "ritual-morning-intro"
   if let url = Bundle.main.url(forResource: name, withExtension: "wav", subdirectory: "sounds") {
    introSound = NSSound(contentsOf: url, byReference: true)
    introSound?.play()
   }
   window.alphaValue = 1
  }
  return true
 }
 func fadeOut() -> Int {
  fading = true
  let duration = NSWorkspace.shared.accessibilityDisplayShouldReduceMotion ? 0.0 : 0.65
  NSAnimationContext.runAnimationGroup { context in
   context.duration = duration
   context.timingFunction = CAMediaTimingFunction(name: .easeInEaseOut)
   checklist?.animator().alphaValue = 0
  }
  return Int(duration * 1000)
 }
 /// Confirms the card can show: there is no backdrop, so nothing else on screen is covered or blocked.
 func present(kind: String) -> Bool {
  guard !reconciling else { return true }
  guard !locked, sessionUnlocked(), checklist != nil, !displays().isEmpty else { hide(); return false }
  activeKind = kind
  return styleChecklist()
 }
 /// The card has no backdrop to paint, so decorative sky frames are never accepted.
 @discardableResult
 func updateSky(width: Int, height: Int, pixels: String, dark: Bool = false) -> Bool { false }
}
