import ActivityKit
import ExpoModulesCore
import Foundation

// Starts, updates and ends the due ritual's Live Activity. JavaScript calls `sync` with the due
// ritual or null (src/features/widgets/ritual-live-activity.ios.ts); at most one runs at a time.

struct RitualActivityInput: Record {
  @Field var ritualId: String = ""
  @Field var title: String = ""
  /// `morning` or `evening`, for the icon.
  @Field var phase: String = "morning"
  @Field var stepCount: Int = 0
  /// ISO 8601; when the ritual stops being due.
  @Field var endsAt: String? = nil
}

public final class RitualActivityModule: Module {
  public func definition() -> ModuleDefinition {
    Name("RitualActivity")

    Function("isSupported") { () -> Bool in
      guard #available(iOS 16.2, *) else { return false }
      return ActivityAuthorizationInfo().areActivitiesEnabled
    }

    AsyncFunction("sync") { (input: RitualActivityInput?) async throws -> String? in
      guard #available(iOS 16.2, *) else { return nil }
      return try await Self.sync(input)
    }
  }

  @available(iOS 16.2, *)
  private static func sync(_ input: RitualActivityInput?) async throws -> String? {
    let running = Activity<RitualActivityAttributes>.activities
    guard let input, !input.ritualId.isEmpty,
      !input.title.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty,
      RitualActivityText.phases.contains(input.phase)
    else {
      // Done, skipped, expired or nothing due: end whatever is showing, right away.
      for activity in running { await activity.end(nil, dismissalPolicy: .immediate) }
      return nil
    }
    let endsAt = input.endsAt.flatMap { raw -> Date? in
      let f = ISO8601DateFormatter()
      f.formatOptions = [.withInternetDateTime, .withFractionalSeconds]
      if let date = f.date(from: raw) { return date }
      f.formatOptions = [.withInternetDateTime]
      return f.date(from: raw)
    }
    let state = RitualActivityAttributes.ContentState(
      stepCount: max(0, input.stepCount), endsAt: endsAt)
    let content = ActivityContent(state: state, staleDate: endsAt)
    // Already showing this ritual: update it in place. Any other ritual's activity ends.
    var current: Activity<RitualActivityAttributes>?
    for activity in running {
      if activity.attributes.ritualId == input.ritualId, activity.attributes.title == input.title,
        activity.attributes.phase == input.phase,
        current == nil
      {
        current = activity
      } else {
        await activity.end(nil, dismissalPolicy: .immediate)
      }
    }
    if let current {
      await current.update(content)
      return current.id
    }
    guard ActivityAuthorizationInfo().areActivitiesEnabled else { return nil }
    if let endsAt, endsAt <= Date() { return nil }
    let activity = try Activity.request(
      attributes: RitualActivityAttributes(
        ritualId: input.ritualId, title: input.title, phase: input.phase),
      content: content, pushType: nil)
    return activity.id
  }
}
