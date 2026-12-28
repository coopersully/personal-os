import AppIntents
import Foundation

// What a Focus changes for Mail, built into both the app and its widgets (`_shared`). The app's
// Focus filter (native/app-shortcuts/MailFocusFilter.swift) writes it; widgets and Siri read the
// account filter here, and iOS applies the interrupt level to notifications on the device.

/// A Mail account, for a widget's or a Focus's account filter.
struct MailAccountEntity: AppEntity {
  static var typeDisplayRepresentation: TypeDisplayRepresentation = "Mail account"
  static var defaultQuery = MailAccountQuery()
  var id: String
  var label: String
  var email: String?
  var displayRepresentation: DisplayRepresentation {
    DisplayRepresentation(title: "\(label)", subtitle: email.map { "\($0)" })
  }
}

struct MailAccountQuery: EntityQuery {
  func entities(for identifiers: [String]) async throws -> [MailAccountEntity] {
    let known = (try? await suggestedEntities()) ?? []
    // Keep a chosen account while offline; the filter uses its ID either way.
    return identifiers.map { id in
      known.first { $0.id == id } ?? MailAccountEntity(id: id, label: "Mail account", email: nil)
    }
  }
  func suggestedEntities() async throws -> [MailAccountEntity] {
    // Every account, even while a Focus narrows what widgets show.
    let result = try await MailGlanceLoader.load(accountIds: [], followFocus: false)
    return result.glance.accounts.map { MailAccountEntity(id: $0.id, label: $0.label, email: $0.email) }
  }
}

/// The answers of Mail's "How often should I interrupt you?" setting, for one Focus.
enum MailFocusInterrupt: String, AppEnum {
  case whenItCantWait = "when_it_cant_wait"
  case daily
  case asItHappens = "as_it_happens"

  static var typeDisplayRepresentation: TypeDisplayRepresentation = "How often Mail interrupts"
  static var caseDisplayRepresentations: [MailFocusInterrupt: DisplayRepresentation] = [
    .whenItCantWait: "Only when it can't wait",
    .daily: "Once a day",
    .asItHappens: "As it happens",
  ]

  /// The `filter-criteria` values the server stamps on pushes that may show during this Focus.
  /// "mail.new" is each new message, "mail.agent" the Mail agent's replies and sent replies, and
  /// "mail.summary" the inbox summary. Mail's filter never holds back Finance.
  var allowedCriteria: [String] {
    switch self {
    case .asItHappens: return MailFocus.allCriteria
    case .whenItCantWait: return ["finance", "mail.agent", "mail.summary"]
    case .daily: return ["finance", "mail.summary"]
    }
  }

  /// Notifications whose criteria are not listed stay silent in Notification Center.
  var notificationPredicate: NSPredicate { NSPredicate(format: "SELF IN %@", allowedCriteria) }
}

enum MailFocus {
  /// Every value the server stamps (apps/api/src/notifications/native-push-service.ts); keep them in step.
  static let allCriteria = ["finance", "mail.agent", "mail.new", "mail.summary"]
  static let accountsKey = "mailFocusAccountIds"

  private static var defaults: UserDefaults? {
    MailWidgetSession.appGroup.flatMap { UserDefaults(suiteName: $0) }
  }

  /// The accounts the current Focus shows; empty when no Focus narrows Mail.
  static var accountIds: [String] {
    get { defaults?.stringArray(forKey: accountsKey) ?? [] }
    set {
      if newValue.isEmpty { defaults?.removeObject(forKey: accountsKey) }
      else { defaults?.set(newValue, forKey: accountsKey) }
    }
  }
}
