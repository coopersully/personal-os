import Foundation

// The ritual Live Activity's data, Foundation only. The iPhone widget target and the app's
// RitualActivity module both build this file (symlinks), and ActivityKit matches their
// `RitualActivityAttributes` by name, so the two sides must never diverge. The ActivityKit
// conformance lives in RitualActivityAttributes+ActivityKit.swift (iOS only).

/// One due ritual. Static for the activity's life: a different ritual is a new activity.
struct RitualActivityAttributes: Codable, Hashable {
  /// What changes while the activity runs.
  struct ContentState: Codable, Hashable {
    /// Steps in the check-in, as the ritual card counts them.
    var stepCount: Int
    /// When the ritual stops being due; the activity is stale after it.
    var endsAt: Date?
  }
  var ritualId: String
  /// `morning` or `evening`. Sunday plan and payday rituals are not Live Activities.
  var kind: String
}

enum RitualActivityText {
  static let kinds: Set<String> = ["morning", "evening"]

  /// "Morning check-in", "Evening check-in".
  static func name(_ kind: String) -> String {
    kind == "evening" ? "Evening check-in" : "Morning check-in"
  }
  /// "Morning check-in · 4 steps". No streaks, counts of missed days or urgency words.
  static func line(kind: String, stepCount: Int) -> String {
    guard stepCount > 0 else { return name(kind) }
    return "\(name(kind)) · \(stepCount == 1 ? "1 step" : "\(stepCount) steps")"
  }
}

/// Opens Today on the ritual that is due; the same link the Start check-in shortcut uses.
let ritualActivityURL = URL(string: "personal-os://today?ritual=due")!
