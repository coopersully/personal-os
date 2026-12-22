import ActivityKit
import AppIntents
import Foundation

// The ritual Live Activity's check button. A LiveActivityIntent runs in the app's process, so this
// file builds into both the app and the widget extension (`_shared`). iOS asks for Face ID first on
// a locked iPhone, and the session in the Keychain is readable only after it.

/// Ticks the current step: the activity moves on at once, the API saves it, and a step that did
/// not save comes back saying so.
@available(iOS 17.0, *)
struct RitualTickIntent: LiveActivityIntent {
  static var title: LocalizedStringResource = "Check off a ritual step"
  static var isDiscoverable = false
  static var authenticationPolicy: IntentAuthenticationPolicy = .requiresAuthentication
  @Parameter(title: "Ritual") var ritualId: String
  @Parameter(title: "Step") var stepId: String
  init() {}
  init(ritualId: String, stepId: String) {
    self.ritualId = ritualId
    self.stepId = stepId
  }

  func perform() async throws -> some IntentResult {
    await RitualTicks.shared.run(ritualId: ritualId, stepId: stepId)
    return .result()
  }
}

/// Saves ticks in the order they were tapped, so each one reads the revision the last one left.
@available(iOS 17.0, *)
private actor RitualTicks {
  static let shared = RitualTicks()
  /// How long "Morning done" stays before the activity leaves the Lock Screen.
  private static let farewell: TimeInterval = 15 * 60
  private var last: Task<Void, Never>?

  func run(ritualId: String, stepId: String) async {
    guard
      let activity = Activity<RitualActivityAttributes>.activities.first(where: {
        $0.attributes.ritualId == ritualId
          && ($0.activityState == .active || $0.activityState == .stale)
      }), let step = activity.content.state.next.first,
      let ticked = activity.content.state.ticking(stepId)
    else { return }
    // The tap belongs to the session it was made in: signing out and back in never saves it.
    let owner = NohmiWidgetAPI.current
    await activity.update(ActivityContent(state: ticked, staleDate: ticked.endsAt))
    let previous = last
    let save = Task {
      await previous?.value
      await Self.save(step, on: activity, as: owner)
    }
    last = save
    await save.value
  }

  private static func save(
    _ step: RitualActivityStep, on activity: Activity<RitualActivityAttributes>,
    as owner: TodaySession?
  ) async {
    do {
      guard let owner else { throw NohmiWidgetAPI.Failure.signedOut }
      let completed = try await RitualActivitySave.tick(
        ritualId: activity.attributes.ritualId, stepId: step.id
      ) { method, path, body in
        try await NohmiWidgetAPI.request(method, path, body: body, as: owner)
      }
      guard completed else {
        // The app may have drawn the ritual from a read taken just before this tick was saved.
        if let again = activity.content.state.ticking(step.id) {
          await activity.update(ActivityContent(state: again, staleDate: again.endsAt))
        }
        return
      }
      let state = activity.content.state.completed
      await activity.end(
        ActivityContent(state: state, staleDate: nil),
        dismissalPolicy: .after(Date().addingTimeInterval(farewell)))
    } catch {
      let state = activity.content.state.restoring(
        step, named: TodayWidgetSettings.showRitualSteps)
      await activity.update(ActivityContent(state: state, staleDate: state.endsAt))
    }
  }
}
