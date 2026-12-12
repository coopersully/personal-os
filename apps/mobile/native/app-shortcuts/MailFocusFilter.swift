import AppIntents
import WidgetKit

// Mail's Focus filter. While a Focus is on it can narrow which accounts Mail's widgets and Siri
// show, and change how often Mail may interrupt. iOS applies the interrupt level on the device by
// matching each push's `filter-criteria`; nothing about the Focus is sent to nohmi. When the Focus
// ends, iOS runs this again with nothing chosen, which clears both.

struct MailFocusFilter: SetFocusFilterIntent {
  static var title: LocalizedStringResource = "Set Mail Focus"
  static var description: IntentDescription? = IntentDescription(
    "Choose which accounts Mail shows and how often it may interrupt during this Focus.")

  @Parameter(title: "Accounts")
  var accounts: [MailAccountEntity]?

  @Parameter(title: "Interrupt me")
  var interrupt: MailFocusInterrupt?

  var displayRepresentation: DisplayRepresentation {
    var parts: [String] = []
    if let accounts, !accounts.isEmpty { parts.append(accounts.map(\.label).joined(separator: ", ")) }
    if let interrupt {
      parts.append(String(localized: MailFocusInterrupt.caseDisplayRepresentations[interrupt]!.title))
    }
    return DisplayRepresentation(
      title: "Mail", subtitle: parts.isEmpty ? "No change" : "\(parts.joined(separator: " · "))")
  }

  var appContext: FocusFilterAppContext {
    FocusFilterAppContext(notificationFilterPredicate: interrupt?.notificationPredicate)
  }

  func perform() async throws -> some IntentResult {
    MailFocus.accountIds = (accounts ?? []).map(\.id)
    WidgetCenter.shared.reloadAllTimelines()
    return .result()
  }
}
