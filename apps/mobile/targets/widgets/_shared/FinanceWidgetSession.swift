import Foundation

// Finances' half of the widget and Siri plumbing, built into both the app and the widget extension
// (`_shared`). It reads with Today's session generation (NohmiWidgetAPI) and Mail's Keychain
// handoff (MailWidgetSession).

/// Settings the app writes to the App Group for widgets and Siri
/// (src/features/widgets/finance-widget-settings.ios.ts). Keep the key in step with that file.
enum FinanceWidgetSettings {
  static let showAmountsKey = "financeShowAmountsWhenLocked"
  /// "Show amounts when locked": off unless the person turned it on in the app.
  static var showAmountsWhenLocked: Bool {
    NohmiWidgetAPI.defaults?.string(forKey: showAmountsKey) == "1"
  }
  static var cache: FinanceGlanceCache? {
    MailWidgetSession.appGroup
      .flatMap { FileManager.default.containerURL(forSecurityApplicationGroupIdentifier: $0) }
      .map(FinanceGlanceCache.init)
  }
}

enum FinanceGlanceLoader {
  static func load() async throws -> FinanceSessionReader.Result {
    try await FinanceSessionReader(
      current: { NohmiWidgetAPI.current },
      access: { MailWidgetSession.read(expecting: $0) },
      cache: FinanceWidgetSettings.cache, now: Date.init,
      fetch: { owner, credentials in
        try FinanceGlance.decode(
          await NohmiWidgetAPI.send(
            "GET", "/v1/finances/glance", owner: owner, credentials: credentials))
      }
    ).load()
  }

  /// What Siri may say now, with the Lock Screen choice read as the answer is given.
  static func spoken() async throws -> FinanceSpoken {
    let result = try await load()
    return result.spoken(
      now: Date(), showAmountsWhenLocked: FinanceWidgetSettings.showAmountsWhenLocked)
  }
}
