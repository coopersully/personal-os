import ExpoModulesCore
import UIKit

/// The shortcut the person picked on the Home Screen icon. One that launches the app arrives before
/// JavaScript runs, so it is held here until the signed-in app takes it.
@MainActor
enum PickedQuickAction {
  nonisolated static let changed = Notification.Name("PersonalOsQuickActionPicked")
  static var type: String?
}

public final class QuickActionsSubscriber: ExpoAppDelegateSubscriber {
  // Expo sends both a cold start's shortcut and a running app's through this one method.
  public func application(
    _ application: UIApplication,
    performActionFor shortcutItem: UIApplicationShortcutItem,
    completionHandler: @escaping (Bool) -> Void
  ) {
    PickedQuickAction.type = shortcutItem.type
    NotificationCenter.default.post(name: PickedQuickAction.changed, object: nil)
    completionHandler(true)
  }
}

public final class QuickActionsModule: Module {
  private var observer: NSObjectProtocol?

  public func definition() -> ModuleDefinition {
    Name("QuickActions")
    Events("onPick")

    OnStartObserving { [weak self] in
      self?.observer = NotificationCenter.default.addObserver(
        forName: PickedQuickAction.changed, object: nil, queue: .main
      ) { [weak self] _ in
        self?.sendEvent("onPick")
      }
    }
    OnStopObserving {
      if let observer = self.observer { NotificationCenter.default.removeObserver(observer) }
      self.observer = nil
    }

    // Returns the picked shortcut once, so it never opens twice.
    AsyncFunction("take") { () -> String? in
      MainActor.assumeIsolated {
        defer { PickedQuickAction.type = nil }
        return PickedQuickAction.type
      }
    }
    .runOnQueue(.main)
  }
}
