import XCTest

@testable import PersonalOsNative

final class RitualActivityModelTests: XCTestCase {
  func testAttributesAndStateEncodeStablyForActivityKit() throws {
    let attributes = RitualActivityAttributes(ritualId: "r1", title: "Payday", phase: "morning")
    let state = RitualActivityAttributes.ContentState(
      stepCount: 4, endsAt: Date(timeIntervalSince1970: 1_800_000_000))
    let encoder = JSONEncoder()
    encoder.outputFormatting = .sortedKeys
    // Both sides of the activity (app module and widget) decode these exact keys.
    XCTAssertEqual(
      String(decoding: try encoder.encode(attributes), as: UTF8.self),
      #"{"phase":"morning","ritualId":"r1","title":"Payday"}"#)
    let encoded = try encoder.encode(state)
    XCTAssertEqual(
      try JSONDecoder().decode(RitualActivityAttributes.ContentState.self, from: encoded), state)
    XCTAssertEqual(
      try JSONDecoder().decode(
        RitualActivityAttributes.ContentState.self, from: Data(#"{"stepCount":2}"#.utf8)),
      RitualActivityAttributes.ContentState(stepCount: 2, endsAt: nil))
  }

  func testLineNamesTheRitualAndStepsWithoutPressure() {
    XCTAssertEqual(
      RitualActivityText.line(title: "Morning check-in", stepCount: 3),
      "Morning check-in · ready · 3 steps")
    XCTAssertEqual(RitualActivityText.line(title: "Sunday plan", stepCount: 1), "Sunday plan · ready · 1 step")
    XCTAssertEqual(RitualActivityText.line(title: " Payday ", stepCount: 0), "Payday · ready")
    let line = RitualActivityText.line(title: "Evening check-in", stepCount: 3).lowercased()
    for word in ["streak", "missed", "late", "!"] { XCTAssertFalse(line.contains(word)) }
    XCTAssertEqual(ritualActivityURL.absoluteString, "personal-os://today?ritual=due")
  }
}
