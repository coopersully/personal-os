import ActivityKit
import ExpoModulesCore
import Foundation

// Starts, updates and ends the due ritual's Live Activity. JavaScript calls `sync` with the due
// ritual or null (src/features/widgets/ritual-live-activity.ios.ts); at most one runs at a time.

struct RitualActivityStepInput: Record {
  @Field var id: String = ""
  @Field var name: String = ""
  /// `check`, `answer`, `decide` or `show`.
  @Field var kind: String = "answer"
}

struct RitualActivityInput: Record {
  @Field var ritualId: String = ""
  @Field var title: String = ""
  /// `morning` or `evening`, for the sky.
  @Field var phase: String = "morning"
  @Field var total: Int = 0
  @Field var done: Int = 0
  /// The next unfinished steps, or none when the person hides step names.
  @Field var next: [RitualActivityStepInput] = []
  @Field var after: String? = nil
  /// ISO 8601; when the ritual stops being due.
  @Field var endsAt: String? = nil
}

public final class RitualActivityModule: Module {
  /// The ritual whose activity was started last, so one the person swiped away is not brought back.
  private static let startedKey = "ritualActivity.started"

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

    // Works on whatever is showing, also after a relaunch, and keeps the progress it shows.
    AsyncFunction("hideNames") { () async -> Void in
      guard #available(iOS 16.2, *) else { return }
      for activity in Self.running {
        let state = activity.content.state.hidingNames
        await activity.update(ActivityContent(state: state, staleDate: state.endsAt))
      }
    }

    AsyncFunction("showNames") { (input: RitualActivityInput) async -> Void in
      guard #available(iOS 16.2, *) else { return }
      for activity in Self.running where activity.attributes.ritualId == input.ritualId {
        let state = activity.content.state.naming(Self.steps(input), done: input.done)
        await activity.update(ActivityContent(state: state, staleDate: state.endsAt))
      }
    }

    // Sign-out: nothing of this person stays on the Lock Screen, "Morning done" included.
    AsyncFunction("clear") { () async -> Void in
      guard #available(iOS 16.2, *) else { return }
      UserDefaults.standard.removeObject(forKey: Self.startedKey)
      for activity in Activity<RitualActivityAttributes>.activities {
        await activity.end(nil, dismissalPolicy: .immediate)
      }
    }
  }

  /// "Morning done" stays for its few minutes: an activity that already ended is not running.
  @available(iOS 16.2, *)
  private static var running: [Activity<RitualActivityAttributes>] {
    Activity<RitualActivityAttributes>.activities.filter {
      $0.activityState == .active || $0.activityState == .stale
    }
  }

  private static func steps(_ input: RitualActivityInput) -> [RitualActivityStep] {
    input.next.map {
      RitualActivityStep(
        id: $0.id, name: $0.name, kind: RitualActivityStep.Kind(rawValue: $0.kind) ?? .answer)
    }
  }

  @available(iOS 16.2, *)
  private static func sync(_ input: RitualActivityInput?) async throws -> String? {
    let running = Self.running
    guard let input, !input.ritualId.isEmpty,
      !input.title.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty,
      RitualActivityText.phases.contains(input.phase)
    else {
      // Done, skipped, expired or nothing due: end whatever is showing, right away.
      UserDefaults.standard.removeObject(forKey: startedKey)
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
      total: max(0, input.total), done: min(max(0, input.done), max(0, input.total)),
      next: steps(input),
      after: input.after, endsAt: endsAt)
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
    // It was started and is gone, so the person swiped it away: it stays away for this ritual.
    let restarting = running.contains { $0.attributes.ritualId == input.ritualId }
    if !restarting, UserDefaults.standard.string(forKey: startedKey) == input.ritualId { return nil }
    guard ActivityAuthorizationInfo().areActivitiesEnabled else { return nil }
    if let endsAt, endsAt <= Date() { return nil }
    let activity = try Activity.request(
      attributes: RitualActivityAttributes(
        ritualId: input.ritualId, title: input.title, phase: input.phase),
      content: content, pushType: nil)
    UserDefaults.standard.set(input.ritualId, forKey: startedKey)
    // The last ritual's "done" makes room for this one.
    for old in Activity<RitualActivityAttributes>.activities where old.activityState == .ended {
      await old.end(nil, dismissalPolicy: .immediate)
    }
    return activity.id
  }
}
