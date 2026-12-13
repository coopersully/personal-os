import AppKit
import XCTest

@testable import PersonalOsNative

final class GlassTests: XCTestCase {
  private let bounds = CGRect(x: 0, y: 0, width: 1100, height: 800)

  func testAllowsOnlyTheBundledOriginAndDebugDevelopmentServer() throws {
    XCTAssertTrue(GlassOrigin.allows(try XCTUnwrap(URL(string: "tauri://localhost/tasks"))))
    for url in [
      "tauri://localhost:5173", "tauri://other.test", "http://localhost:5174",
      "https://localhost:5173", "http://other.test:5173", "tauri://name@localhost/tasks",
    ] {
      XCTAssertFalse(GlassOrigin.allows(try XCTUnwrap(URL(string: url))), url)
    }
    let development = try XCTUnwrap(URL(string: "http://localhost:5173/calendar"))
    #if DEBUG
      XCTAssertTrue(GlassOrigin.allows(development))
    #else
      XCTAssertFalse(GlassOrigin.allows(development))
    #endif
  }

  func testPlacesChatBelowTitleBarAtBothZoomLevels() throws {
    for scale: CGFloat in [1, 1.25] {
      let viewport = try XCTUnwrap(
        GlassViewport(width: 1100 / scale, height: 768 / scale, bounds: bounds))
      let input = CGRect(x: 796 / scale, y: 706 / scale, width: 288 / scale, height: 50 / scale)
      let result = viewport.rect(input)
      XCTAssertEqual(result.minY, 12, accuracy: 0.001)
      XCTAssertEqual(result.minX, 796, accuracy: 0.001)
      XCTAssertEqual(result.height, 50, accuracy: 0.001)
    }
  }

  func testFloatingTintIsBoundedAndDoesNotChangeEditorButtons() {
    var surface = GlassSurface(
      x: 0, y: 0, width: 52, height: 52, radius: 26, title: "Compose", primary: true, pressed: false
    )
    surface.tint = 0x005be6
    XCTAssertEqual(surface.actionColor, .controlAccentColor)
    surface.floating = true
    XCTAssertEqual(surface.actionColor.blueComponent, 230.0 / 255, accuracy: 0.001)
    surface.tint = .max
    XCTAssertEqual(surface.actionColor, .controlAccentColor)
  }

  func testRejectsUnusableGeometryAndOversizedActionLabels() {
    XCTAssertNil(GlassViewport(width: 0, height: 768, bounds: bounds))
    XCTAssertNil(GlassViewport(width: 1100, height: .infinity, bounds: bounds))
    XCTAssertNil(GlassViewport(width: 1, height: 1, bounds: bounds))
    func valid(_ radius: CGFloat, _ title: String? = nil) -> Bool {
      GlassSurface(
        x: 0, y: 0, width: 88, height: 32, radius: radius,
        title: title, primary: true, pressed: false
      ).valid
    }
    XCTAssertTrue(valid(16, "Save changes"))
    XCTAssertTrue(valid(0))
    XCTAssertFalse(valid(17))
    XCTAssertFalse(valid(.nan))
    XCTAssertFalse(valid(16, String(repeating: "a", count: 41)))
  }
}
