import ExpoModulesCore
import UIKit

// Reads and changes the app's Home Screen icon. The names are the icon sets that
// plugins/with-app-icons.cjs adds; nil is the app's own icon. iOS shows its own message when the
// icon changes.
public final class AppIconModule: Module {
  public func definition() -> ModuleDefinition {
    Name("AppIcon")

    AsyncFunction("current") { () async -> String? in
      await MainActor.run { UIApplication.shared.alternateIconName }
    }

    AsyncFunction("set") { (name: String?) async throws -> Void in
      guard await MainActor.run(body: { UIApplication.shared.supportsAlternateIcons }) else {
        throw AppIconUnsupported()
      }
      try await UIApplication.shared.setAlternateIconName(name)
    }
  }
}

final class AppIconUnsupported: Exception, @unchecked Sendable {
  override var reason: String { "This device can't change app icons." }
}
