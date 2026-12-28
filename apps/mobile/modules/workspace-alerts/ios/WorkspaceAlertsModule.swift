import ExpoModulesCore
import Intents
import UserNotifications

// Pushes get their workspace icon from targets/notifications. A notification the app schedules
// itself never passes through that extension, so this gives it the same look while it waits.
public final class WorkspaceAlertsModule: Module {
  public func definition() -> ModuleDefinition {
    Name("WorkspaceAlerts")

    // Replaces waiting requests with ones that show the workspace's icon. iOS keeps one request per
    // identifier, so this never adds a notification.
    AsyncFunction("dress") { (identifiers: [String], workspace: String) async throws -> Void in
      guard let workspace = AlertWorkspace(rawValue: workspace) else { return }
      let center = UNUserNotificationCenter.current()
      let waiting = await center.pendingNotificationRequests()
        .filter { identifiers.contains($0.identifier) }
      for request in waiting {
        // Nothing has arrived yet, so there is no incoming message to tell iOS about.
        let content = try await AlertDressing.dress(
          request.content, from: .workspace(workspace), donate: false)
        try await center.add(
          UNNotificationRequest(
            identifier: request.identifier, content: content, trigger: request.trigger))
      }
    }

    // At sign-out, forgets who wrote to the person who was signed in.
    AsyncFunction("forgetSenders") { () async throws -> Void in
      try await INInteraction.deleteAll()
    }
  }
}
