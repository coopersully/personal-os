import AppIntents
import UIKit

// Mail's two Siri phrases, built into the app itself (plugins/with-app-shortcuts.cjs): App
// Shortcuts can only be registered by an app, not by its widgets. Mail may use at most these two
// phrases; register no others. Siri only ever saves a draft; nothing is sent by voice.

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
  var accountId: String
  var name: String?
  var address: String
  /// Where the reply goes: the latest message's Reply-To, else the sender.
  var recipient: MailGlancePerson
  var subject: String
  var display: String { MailGlancePerson(name: name, address: address).display }
  var displayRepresentation: DisplayRepresentation {
    DisplayRepresentation(title: "\(display)", subtitle: "\(subject)")
  }
}

struct MailReplyQuery: EntityStringQuery {
  func suggestedEntities() async throws -> [MailReplyEntity] {
    let result = try await MailGlanceLoader.load(accountIds: [])
    return result.glance.needsReply.map {
      MailReplyEntity(
        id: $0.threadId, accountId: $0.accountId, name: $0.from.name, address: $0.from.address,
        recipient: $0.replyTo ?? $0.from, subject: $0.subject)
    }
  }
  func entities(for identifiers: [String]) async throws -> [MailReplyEntity] {
    try await suggestedEntities().filter { identifiers.contains($0.id) }
  }
  func entities(matching string: String) async throws -> [MailReplyEntity] {
    try await suggestedEntities().filter {
      $0.display.localizedCaseInsensitiveContains(string)
        || $0.subject.localizedCaseInsensitiveContains(string)
    }
  }
}

/// Saves a nohmi draft reply and opens it for review. Siri never sends: the person reviews and
/// sends it in the app. An unsent nohmi draft on the conversation is reused rather than doubled.
/// The draft starts empty; a Mail agent writes it when one is added.
struct DraftReplyIntent: AppIntent {
  static var title: LocalizedStringResource = "Draft a reply"
  static var description = IntentDescription(
    "Save a draft reply in nohmi and open it for review. Nothing is sent until you send it.")
  static var openAppWhenRun = true

  @Parameter(title: "Person", requestValueDialog: "Who do you want to reply to?")
  var person: MailReplyEntity

  @MainActor
  func perform() async throws -> some IntentResult {
    let draftId: String?
    do {
      draftId = try await MailReplyDraftPlan.draft(
        existing: { try await MailReplyDrafts.unsent(for: person) },
        create: { try await MailReplyDrafts.create(for: person) })
    } catch MailGlanceLoader.Failure.signedOut {
      throw NativeError.message("Open nohmi and sign in to continue")
    } catch MailGlanceLoader.Failure.locked {
      throw NativeError.message("Unlock your iPhone to continue")
    } catch MailGlanceLoader.Failure.unavailable(let message) {
      throw NativeError.message(message)
    }
    // With no draft the conversation still opens, so the person can reply there.
    await UIApplication.shared.open(mailThreadURL(person.id, draft: draftId))
    return .result()
  }
}

enum MailReplyDrafts {
  private struct Draft: Decodable {
    var id: String
    var threadId: String?
    var sentAt: String?
    var sendStatus: String
  }

  /// The ID of an unsent nohmi draft on the conversation, if one exists. Only this
  /// conversation's drafts are read; a response over the transport limit throws, and the plan
  /// then saves a new draft instead.
  static func unsent(for person: MailReplyEntity) async throws -> String? {
    struct Drafts: Decodable { var drafts: [Draft] }
    let existing = try JSONDecoder().decode(
      Drafts.self,
      from: await MailGlanceLoader.authorized(
        path: "/v1/mail/drafts", query: [URLQueryItem(name: "threadId", value: person.id)]))
    return existing.drafts.first(where: {
      $0.threadId == person.id && $0.sentAt == nil && $0.sendStatus == "draft"
    })?.id
  }

  /// Saves an empty draft reply on the conversation and returns its ID.
  static func create(for person: MailReplyEntity) async throws -> String {
    struct Created: Decodable { var draft: Draft }
    let created = try JSONDecoder().decode(
      Created.self,
      from: await MailGlanceLoader.authorized(
        path: "/v1/mail/drafts", method: "POST", body: try body(for: person)))
    return created.draft.id
  }

  static func body(for person: MailReplyEntity) throws -> Data {
    struct Recipient: Encodable {
      var address: String
      var name: String?
      func encode(to encoder: Encoder) throws {
        var c = encoder.container(keyedBy: CodingKeys.self)
        try c.encode(address, forKey: .address)
        try c.encode(name, forKey: .name)
      }
      enum CodingKeys: String, CodingKey { case address, name }
    }
    struct Body: Encodable {
      var accountId: String
      var threadId: String
      var to: [Recipient]
      var cc: [Recipient] = []
      var subject: String
      var body = ""
    }
    let encoder = JSONEncoder()
    encoder.outputFormatting = .sortedKeys
    let name = person.recipient.name?.trimmingCharacters(in: .whitespacesAndNewlines)
    return try encoder.encode(
      Body(
        accountId: person.accountId, threadId: person.id,
        to: [
          Recipient(address: person.recipient.address, name: name?.isEmpty == false ? name : nil)
        ],
        subject: replySubject(person.subject)))
  }

  /// "Re: Lease renewal", without doubling an existing "Re:".
  static func replySubject(_ subject: String) -> String {
    let trimmed = subject.trimmingCharacters(in: .whitespaces)
    return trimmed.lowercased().hasPrefix("re:") ? trimmed : "Re: \(trimmed)"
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
  }
}
