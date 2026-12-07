import XCTest

@testable import PersonalOsNative

final class RitualActivityModelTests: XCTestCase {
  func testAttributesAndStateEncodeStablyForActivityKit() throws {
    let attributes = RitualActivityAttributes(ritualId: "r1", kind: "morning")
    let state = RitualActivityAttributes.ContentState(
      stepCount: 4, endsAt: Date(timeIntervalSince1970: 1_800_000_000))
    let encoder = JSONEncoder()
    encoder.outputFormatting = .sortedKeys
    // Both sides of the activity (app module and widget) decode these exact keys.
    XCTAssertEqual(
      String(decoding: try encoder.encode(attributes), as: UTF8.self),
      #"{"kind":"morning","ritualId":"r1"}"#)
    let encoded = try encoder.encode(state)
    XCTAssertEqual(
      try JSONDecoder().decode(RitualActivityAttributes.ContentState.self, from: encoded), state)
    XCTAssertEqual(
      try JSONDecoder().decode(
        RitualActivityAttributes.ContentState.self, from: Data(#"{"stepCount":2}"#.utf8)),
      RitualActivityAttributes.ContentState(stepCount: 2, endsAt: nil))
  }

  func testLineNamesTheRitualAndStepsWithoutPressure() {
    XCTAssertEqual(RitualActivityText.line(kind: "morning", stepCount: 4), "Morning check-in · 4 steps")
    XCTAssertEqual(RitualActivityText.line(kind: "evening", stepCount: 1), "Evening check-in · 1 step")
    XCTAssertEqual(RitualActivityText.line(kind: "evening", stepCount: 0), "Evening check-in")
    for line in [RitualActivityText.line(kind: "morning", stepCount: 3)] {
      for word in ["streak", "missed", "late", "!"] { XCTAssertFalse(line.lowercased().contains(word)) }
    }
    XCTAssertEqual(ritualActivityURL.absoluteString, "personal-os://today?ritual=due")
  }
}
