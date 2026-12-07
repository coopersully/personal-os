import AppKit
import XCTest
@testable import PersonalOsNative

/// NOH-59: a due ritual rests as a card. It never fills a display, blocks input or opens itself.
final class RitualDisplayTests: XCTestCase {
 private func onMain(_ work: () -> Void) {
  if Thread.isMainThread { work() } else { DispatchQueue.main.sync(execute: work) }
 }
 private func address(_ window: NSWindow) -> UInt64 {
  UInt64(UInt(bitPattern: Unmanaged.passUnretained(window).toOpaque()))
 }
 private func otherAppWindows(excluding: NSWindow) -> [NSWindow] {
  NSApp.windows.filter { $0 !== excluding && $0.isVisible }
 }

 func testRestingCardSitsInTheVisibleCornerAndOpenedCardStaysSmallerThanTheDisplay() {
  let display = RitualDisplay(id: 1, frame: NSRect(x: 0, y: 0, width: 1440, height: 900), scale: 2,
                              visibleFrame: NSRect(x: 0, y: 70, width: 1440, height: 805))
  let resting = ritualCardFrame(on: display, expanded: false)
  XCTAssertEqual(resting, NSRect(x: 1440 - 24 - 340, y: 70 + 24, width: 340, height: 176))
  let opened = ritualCardFrame(on: display, expanded: true)
  XCTAssertEqual(opened.size, NSSize(width: 560, height: 757))
  XCTAssertTrue(display.visibleFrame!.contains(opened))
  XCTAssertNotEqual(opened, display.frame)
  // A small or negative-origin display clamps the card without multiplying Retina scale.
  let small = RitualDisplay(id: 2, frame: NSRect(x: -800, y: -200, width: 320, height: 240), scale: 1)
  XCTAssertTrue(small.frame.contains(ritualCardFrame(on: small, expanded: false)))
  XCTAssertTrue(small.frame.contains(ritualCardFrame(on: small, expanded: true)))
 }

 func testDueRitualRestsAsACardWithoutBlockersAndOpensOnlyWhenAsked() {
  onMain {
   _ = NSApplication.shared
   let primary = RitualDisplay(id: 1, frame: NSRect(x: 0, y: 0, width: 1440, height: 900), scale: 2)
   let left = RitualDisplay(id: 2, frame: NSRect(x: -1920, y: 0, width: 1920, height: 1080), scale: 1)
   var displays = [primary, left]
   let centre = NotificationCenter()
   var presentations = 0
   // No test window is ordered onto the real user's desktop.
   let manager = RitualBackdrop(displays: { displays }, sessionUnlocked: { true },
                                orderFront: { _ in presentations += 1 }, notifications: centre)
   let checklist = NSWindow(contentRect: NSRect(x: 200, y: 100, width: 800, height: 600),
                            styleMask: [.borderless], backing: .buffered, defer: false)
   checklist.isReleasedWhenClosed = false
   let draft = NSTextField(string: "my unfinished answer")
   checklist.contentView?.addSubview(draft)
   defer { manager.hide(); checklist.close() }
   let before = otherAppWindows(excluding: checklist).count
   XCTAssertTrue(manager.styleChecklist(windowAddress: address(checklist), prepare: true))
   XCTAssertEqual(checklist.frame, ritualCardFrame(on: primary, expanded: false))
   XCTAssertEqual(checklist.alphaValue, 0)
   XCTAssertTrue(manager.present(kind: "morning"))
   XCTAssertFalse(manager.expanded, "A due ritual never opens by itself")
   XCTAssertEqual(checklist.level, NSWindow.Level.floating)
   XCTAssertLessThan(checklist.level.rawValue, NSWindow.Level.modalPanel.rawValue)
   XCTAssertNil(checklist.parent)
   XCTAssertEqual(otherAppWindows(excluding: checklist).count, before, "No backdrop covers any display")
   XCTAssertEqual(presentations, 0, "Presenting does not order a takeover window to the front")

   XCTAssertTrue(manager.styleChecklist(expand: true))
   XCTAssertTrue(manager.expanded)
   XCTAssertEqual(checklist.frame, ritualCardFrame(on: primary, expanded: true))
   // Periodic refreshes keep the person's choice.
   XCTAssertTrue(manager.present(kind: "morning"))
   XCTAssertEqual(checklist.frame, ritualCardFrame(on: primary, expanded: true))
   XCTAssertTrue(manager.styleChecklist(expand: false))
   XCTAssertEqual(checklist.frame, ritualCardFrame(on: primary, expanded: false))

   // Losing the primary display moves the card to the remaining one without replacing its content.
   displays = [left]
   centre.post(name: NSApplication.didChangeScreenParametersNotification, object: nil)
   XCTAssertEqual(checklist.frame, ritualCardFrame(on: left, expanded: false))
   XCTAssertTrue(draft.superview === checklist.contentView)
   XCTAssertEqual(draft.stringValue, "my unfinished answer")
  }
 }

 func testUnknownSessionNoDisplaysAndHideCannotRevealTheCard() {
  onMain {
   _ = NSApplication.shared
   let display = RitualDisplay(id: 8, frame: NSRect(x: 0, y: 0, width: 1280, height: 800), scale: 1)
   var displays = [display]
   var unlocked = true
   let centre = NotificationCenter()
   let manager = RitualBackdrop(displays: { displays }, sessionUnlocked: { unlocked }, orderFront: { _ in }, notifications: centre)
   let checklist = NSWindow(contentRect: display.frame, styleMask: [.borderless], backing: .buffered, defer: false)
   checklist.isReleasedWhenClosed = false
   defer { manager.hide(); checklist.close() }
   XCTAssertTrue(manager.styleChecklist(windowAddress: address(checklist)))
   XCTAssertTrue(manager.present(kind: "night"))
   unlocked = false
   centre.post(name: NSApplication.didChangeScreenParametersNotification, object: nil)
   XCTAssertFalse(checklist.isVisible)
   unlocked = true
   XCTAssertFalse(manager.present(kind: "night"), "Display notifications cannot bypass the readiness handshake")
   XCTAssertTrue(manager.styleChecklist(windowAddress: address(checklist)))
   XCTAssertTrue(manager.present(kind: "night"))
   displays = []
   XCTAssertFalse(manager.present(kind: "night"))
   displays = [display]
   XCTAssertFalse(manager.styleChecklist(expand: true), "Hide forgets the window until it is bound again")
   XCTAssertFalse(manager.updateSky(width: 1, height: 1, pixels: Data([1, 2, 3, 255]).base64EncodedString()))
  }
 }
}
