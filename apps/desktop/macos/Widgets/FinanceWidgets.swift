import Foundation
import SwiftUI
import WidgetKit

// Finances on the Mac desktop: how the shared widgets (FinanceWidgetContent.swift) read the glance
// with the desktop app's signed-in session, and which sizes the Mac offers.

enum FinanceWidgetBackend {
  static var accent: Color { DesignTokens.Role.workspaceFinances }
  static var foreground: Color { DesignTokens.Role.foreground }
  static var secondary: Color { DesignTokens.Role.foregroundSecondary }
  static var track: Color { DesignTokens.Role.separator }
  /// Amounts are always redacted on a locked or shared screen.
  static var hidesAmountsWhenLocked: Bool { true }

  static func url(_ route: FinanceWidgetRoute) -> URL {
    switch route {
    case .overview, .bills: return widgetRoute("/finances")
    case .setup: return widgetRoute("/finances/setup")
    case .budget: return widgetRoute("/finances/plan")
    case .settings: return widgetRoute("/settings?page=desktop")
    }
  }

  private static let financesOff = FinanceEntry.Message(
    title: "Finances is off", detail: "Turn on Finances in nohmi Desktop settings.",
    route: .settings)

  /// The signed-in session, only while Finances is on for this Mac.
  static var identity: String? { SharedSnapshotStore.read()?.financeIdentity }
  static var changedSession: FinanceEntry.Message { financesOff }

  static func current(_ entry: FinanceEntry) -> FinanceEntry.State {
    guard let read = entry.identity, read != identity else { return entry.display }
    return .message(changedSession)
  }

  static func message(for error: Error) -> FinanceEntry.Message {
    switch error {
    case FinanceWidgetFailure.signedOut: return FinanceEntry.signedOut
    case FinanceWidgetFailure.financesOff: return financesOff
    case FinanceWidgetFailure.needsKeychain:
      return FinanceEntry.Message(
        title: "Finish setup", detail: "Open nohmi once so this widget can read Finances.")
    default: return FinanceEntry.unavailable
    }
  }

  static func entry(now: Date) async -> FinanceEntry {
    do {
      let result = try await load(now: now)
      return FinanceEntry(
        date: now, display: .ready(result.glance, fromCache: result.fromCache),
        timeZone: result.timeZone, identity: result.identity)
    } catch {
      return FinanceEntry(date: now, display: .message(message(for: error)))
    }
  }

  // MARK: "Needs you"

  static var answers: FinanceAnswerStore? {
    SharedSnapshotStore.container.map(FinanceAnswerStore.init)
  }
  static func forgetGlance() {
    SharedSnapshotStore.container.map(FinanceGlanceCache.init)?.clear()
  }
  static func requireIdentity() throws -> String {
    guard let snapshot = SharedSnapshotStore.read() else {
      answers?.clear()
      throw FinanceWidgetFailure.signedOut
    }
    guard let identity = snapshot.financeIdentity else { throw FinanceWidgetFailure.financesOff }
    return identity
  }
  /// The Mac identity is the server and account, but the Keychain token is per server, so the
  /// server confirms whose token it is before a question is read or answered.
  static func client(_ rendered: String) -> FinanceQuestionClient {
    FinanceQuestionClient(identity: rendered) { method, path, body in
      guard let snapshot = SharedSnapshotStore.read(), snapshot.financeIdentity == rendered else {
        throw FinanceQuestionFailure.switched
      }
      let origin = try canonicalOrigin(snapshot.serverUrl)
      guard let group = SessionKeychain.accessGroup, !group.isEmpty,
        let token = try SessionKeychain.getCurrent(origin)
      else { throw FinanceWidgetFailure.needsKeychain }
      let transport = WidgetTransport(account: snapshot.accountId)
      let me = try await transport.request(origin: origin, path: "/v1/me", token: token)
      guard mailSignedInAccountId(me) == snapshot.accountId else {
        throw FinanceQuestionFailure.switched
      }
      // Finances may have been turned off, or the session replaced, while `/v1/me` was pending.
      guard identity == rendered, try SessionKeychain.getCurrent(origin) == token else {
        throw FinanceQuestionFailure.switched
      }
      let json = try await transport.request(
        origin: origin, path: path, token: token, method: method,
        body: try body.map { try JSONSerialization.data(withJSONObject: $0) })
      guard identity == rendered else { throw FinanceQuestionFailure.switched }
      return try JSONSerialization.data(withJSONObject: json)
    }
  }

  /// Several Finance widgets share one request through the identity-scoped App Group cache, and a
  /// failed request falls back to the cached glance marked out of date.
  private static func load(now: Date) async throws -> FinanceWidgetResult {
    guard let store = SharedSnapshotStore.fileStore else { throw FinanceWidgetFailure.signedOut }
    return try await store.loadFinance(now: now) { snapshot in
      let origin = try canonicalOrigin(snapshot.serverUrl)
      guard let group = SessionKeychain.accessGroup, !group.isEmpty,
        let token = try SessionKeychain.getCurrent(origin)
      else { throw FinanceWidgetFailure.needsKeychain }
      let json = try await WidgetTransport(account: snapshot.accountId).request(
        origin: origin, path: "/v1/finances/glance", token: token)
      return try FinanceGlance.decode(JSONSerialization.data(withJSONObject: json))
    }
  }
}

struct FinanceWidgetView: View {
  let entry: FinanceEntry
  let kind: FinanceWidgetKind
  @Environment(\.widgetFamily) private var family
  var body: some View {
    FinanceWidgetContent(entry: entry, kind: kind, family: family)
      .containerBackground(.background, for: .widget)
      .widgetURL(FinanceWidgetBackend.url(FinanceWidgetContent.route(entry, kind: kind)))
  }
}

struct FinanceVerdictWidget: Widget {
  var body: some WidgetConfiguration {
    StaticConfiguration(
      kind: "app.personal-os.desktop.finance-verdict", provider: FinanceProvider()
    ) {
      FinanceWidgetView(entry: $0, kind: .verdict)
    }
    .configurationDisplayName("Am I okay?")
    .description("Your Finances verdict in one line. Turn on Finances in nohmi Desktop settings.")
    .supportedFamilies([.systemSmall])
  }
}

struct FinanceLeftToSpendWidget: Widget {
  var body: some WidgetConfiguration {
    StaticConfiguration(
      kind: "app.personal-os.desktop.finance-left-to-spend", provider: FinanceProvider()
    ) { FinanceWidgetView(entry: $0, kind: .leftToSpend) }
    .configurationDisplayName("Left to spend")
    .description("What's left in your flexible categories until payday. Never rent or bills.")
    .supportedFamilies([.systemSmall, .systemMedium])
  }
}

struct FinanceNextBillWidget: Widget {
  var body: some WidgetConfiguration {
    StaticConfiguration(
      kind: "app.personal-os.desktop.finance-next-bill", provider: FinanceProvider()
    ) {
      FinanceWidgetView(entry: $0, kind: .nextBill)
    }
    .configurationDisplayName("Next bill")
    .description("Your next bill and whether it's covered before payday.")
    .supportedFamilies([.systemSmall])
  }
}

struct FinanceGoalWidget: Widget {
  var body: some WidgetConfiguration {
    StaticConfiguration(kind: "app.personal-os.desktop.finance-goal", provider: FinanceProvider()) {
      FinanceWidgetView(entry: $0, kind: .goal)
    }
    .configurationDisplayName("Goal")
    .description("Progress on your top savings goal.")
    .supportedFamilies([.systemSmall])
  }
}
