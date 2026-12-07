import AppIntents
import UIKit

// Mail's two Siri phrases, built into the app itself (plugins/with-app-shortcuts.cjs): App
// Shortcuts can only be registered by an app, not by its widgets. Mail may use at most these two
// phrases; register no others. Nothing is ever sent by voice.

struct WhatNeedsMeIntent: AppIntent {
  static var title: LocalizedStringResource = "What needs me?"
  static var description = IntentDescription("Hear who needs a reply in Mail, longest waiting first.")
  static var openAppWhenRun = false

  func perform() async throws -> some IntentResult & ProvidesDialog {
    do {
      let result = try await MailGlanceLoader.load(accountIds: [])
      let answer = MailGlanceText.needsYouSpoken(result.glance, now: Date())
      NohmiShortcuts.updateAppShortcutParameters()
      return .result(dialog: "\(result.stale ? "From the last check: " + answer : answer)")
    } catch {
      return .result(dialog: "\(MailGlanceSpokenFailure.text(error))")
    }
  }
}

/// A conversation that needs a reply, so Siri can be told whom to reply to.
struct MailReplyEntity: AppEntity {
  static var typeDisplayRepresentation: TypeDisplayRepresentation = "Person who needs a reply"
  static var defaultQuery = MailReplyQuery()
  var id: String
  var name: String
  var subject: String
  var displayRepresentation: DisplayRepresentation {
    DisplayRepresentation(title: "\(name)", subtitle: "\(subject)")
  }
}

struct MailReplyQuery: EntityStringQuery {
  func suggestedEntities() async throws -> [MailReplyEntity] {
    let result = try await MailGlanceLoader.load(accountIds: [])
    return result.glance.needsReply.map {
      MailReplyEntity(id: $0.threadId, name: $0.from.display, subject: $0.subject)
    }
  }
  func entities(for identifiers: [String]) async throws -> [MailReplyEntity] {
    try await suggestedEntities().filter { identifiers.contains($0.id) }
  }
  func entities(matching string: String) async throws -> [MailReplyEntity] {
    try await suggestedEntities().filter {
      $0.name.localizedCaseInsensitiveContains(string)
        || $0.subject.localizedCaseInsensitiveContains(string)
    }
  }
}

/// Opens the conversation so the person can write, or review a reply nohmi already drafted.
struct DraftReplyIntent: AppIntent {
  static var title: LocalizedStringResource = "Draft a reply"
  static var description = IntentDescription(
    "Open a conversation that needs your reply. Nothing is sent until you send it.")
  static var openAppWhenRun = true

  @Parameter(title: "Person", requestValueDialog: "Who do you want to reply to?")
  var person: MailReplyEntity

  @MainActor
  func perform() async throws -> some IntentResult {
    await UIApplication.shared.open(mailThreadURL(person.id))
    return .result()
  }
}

struct NohmiShortcuts: AppShortcutsProvider {
  static var appShortcuts: [AppShortcut] {
    AppShortcut(
      intent: WhatNeedsMeIntent(), phrases: ["What needs me in \(.applicationName)?"],
      shortTitle: "What needs me?", systemImageName: "tray")
    AppShortcut(
      intent: DraftReplyIntent(), phrases: ["Draft a reply to \(\.$person) in \(.applicationName)"],
      shortTitle: "Draft a reply", systemImageName: "arrowshape.turn.up.left")
    AppShortcut(
      intent: WhatsNextIntent(), phrases: ["What's next in \(.applicationName)?"],
      shortTitle: "What's next?", systemImageName: "calendar")
    AppShortcut(
      intent: WhenAmIFreeIntent(), phrases: ["When am I free today in \(.applicationName)?"],
      shortTitle: "When am I free?", systemImageName: "clock")
  }
}
