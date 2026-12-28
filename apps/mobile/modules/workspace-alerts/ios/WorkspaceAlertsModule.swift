import ExpoModulesCore
import Intents
import UserNotifications

// Pushes get their workspace icon from targets/notifications. A notification the app schedules
// itself never passes through that extension, so this gives it the same look while it waits.
public final class WorkspaceAlertsModule: Module {
  public func definition() -> ModuleDefinition {
    Name("WorkspaceAlerts")

    // Replaces waiting requests with ones that show the workspace's icon. `fireTimes` maps each
    // identifier to when it is due, in milliseconds. One about to fire is left alone, so it can't
    // appear and then be scheduled again.
    AsyncFunction("dress") { (fireTimes: [String: Double], workspace: String) async throws -> Void in
      guard let workspace = AlertWorkspace(rawValue: workspace) else { return }
      let center = UNUserNotificationCenter.current()
      let waiting = await center.pendingNotificationRequests()
        .filter { fireTimes[$0.identifier] != nil }
      for request in waiting {
        // Nothing has arrived yet, so there is no incoming message to tell iOS about.
        let content = try await AlertDressing.dress(
          request.content, from: .workspace(workspace), donate: false)
        guard let fireTime = fireTimes[request.identifier] else { continue }
        let wait = Date(timeIntervalSince1970: fireTime / 1000).timeIntervalSinceNow
        guard wait > 2 else { continue }
        try await center.add(
          UNNotificationRequest(
            identifier: request.identifier, content: content,
            trigger: UNTimeIntervalNotificationTrigger(timeInterval: wait, repeats: false)))
      }
    }

    // At sign-out, forgets who wrote to the person who was signed in.
    AsyncFunction("forgetSenders") { () async throws -> Void in
      try await INInteraction.deleteAll()
    }
  }
}
