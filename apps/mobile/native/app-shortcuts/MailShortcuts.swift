import AppIntents
import UIKit
import WidgetKit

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
  init(
    id: String, accountId: String, name: String?, address: String, recipient: MailGlancePerson,
    subject: String
  ) {
    (self.id, self.accountId, self.name, self.address, self.recipient, self.subject) =
      (id, accountId, name, address, recipient, subject)
  }
  init(_ row: MailGlanceNeedsReply) {
    self.init(
      id: row.threadId, accountId: row.accountId, name: row.from.name, address: row.from.address,
      recipient: row.replyTo ?? row.from, subject: row.subject)
  }
  var displayRepresentation: DisplayRepresentation {
    DisplayRepresentation(title: "\(display)", subtitle: "\(subject)")
  }
}

struct MailReplyQuery: EntityStringQuery {
  func suggestedEntities() async throws -> [MailReplyEntity] {
    let result = try await MailGlanceLoader.load(accountIds: [])
    return result.glance.needsReply.map(MailReplyEntity.init)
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
  func perform() async throws -> some IntentResult & ProvidesDialog {
    let outcome: MailReplyDraftPlan.Outcome
    do {
      outcome = try await MailReplyDraftPlan.draft(
        on: person.id, drafts: { try await MailReplyDrafts.list(for: person) },
        create: { try await MailReplyDrafts.create(for: person) })
    } catch {
      throw MailGlanceLoader.explained(error)
    }
    // With no draft the conversation still opens, so the person can reply there.
    await UIApplication.shared.open(mailThreadURL(person.id, draft: outcome.draftId))
    return .result(dialog: "\(outcome.spoken ?? "Your draft reply to \(person.display) is ready to review.")")
  }
}

enum MailReplyDrafts {
  typealias Draft = MailReplyDraftPlan.Draft

  /// The conversation's drafts. Only this conversation's are read; a response over the
  /// transport limit throws, and the plan then opens the conversation without saving a draft.
  static func list(for person: MailReplyEntity) async throws -> [Draft] {
    struct Drafts: Decodable { var drafts: [Draft] }
    return try JSONDecoder().decode(
      Drafts.self,
      from: await MailGlanceLoader.authorized(
        path: "/v1/mail/drafts", query: [URLQueryItem(name: "threadId", value: person.id)])
    ).drafts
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

// Plain Shortcuts actions. They have no Siri phrase of their own, so Mail still registers only the
// two phrases below; people add these to their own shortcuts.

/// The result of Get mail that needs me. A shortcut reads the conversations, the total and whether
/// any were left out as properties, so it never mistakes the short list for all of them.
struct MailNeedsYouEntity: AppEntity {
  static var typeDisplayRepresentation: TypeDisplayRepresentation = "Mail that needs you"
  static var defaultQuery = MailNeedsYouQuery()
  /// When the glance was made.
  var id: String
  @Property(title: "Conversations")
  var conversations: [MailReplyEntity]
  @Property(title: "Total that need a reply")
  var total: Int
  @Property(title: "Has more than listed")
  var hasMore: Bool
  var summary: String

  init(_ answer: MailNeedsMeList.Answer) {
    id = answer.generatedAt
    summary = MailNeedsMeList.dialog(answer)
    conversations = answer.listed.map(MailReplyEntity.init)
    total = answer.total
    hasMore = answer.hasMore
  }
  var displayRepresentation: DisplayRepresentation {
    DisplayRepresentation(
      title: "\(summary)",
      subtitle: "\(conversations.map(\.display).joined(separator: ", "))")
  }
}

/// Finds a result again only while Mail's latest state is the one it came from; an older result
/// is never re-created from newer mail.
struct MailNeedsYouQuery: EntityQuery {
  func entities(for identifiers: [String]) async throws -> [MailNeedsYouEntity] {
    let result = try await MailGlanceLoader.load(accountIds: [])
    guard let answer = try? MailNeedsMeList.answer(result.glance, stale: result.stale),
      identifiers.contains(answer.generatedAt)
    else { return [] }
    return [MailNeedsYouEntity(answer)]
  }
}

/// Returns the people who need a reply, longest waiting first, for use in a shortcut. Only Mail's
/// latest state is used: when only an earlier copy can be read the action fails rather than
/// return an old, possibly empty, list as current.
struct GetMailThatNeedsMeIntent: AppIntent {
  static var title: LocalizedStringResource = "Get mail that needs me"
  static var description = IntentDescription(
    "Get up to six conversations that need your reply, longest waiting first, with how many need a reply in all and whether some weren't listed.")
  static var openAppWhenRun = false

  func perform() async throws -> some IntentResult & ReturnsValue<MailNeedsYouEntity> & ProvidesDialog {
    let answer: MailNeedsMeList.Answer
    do {
      let result = try await MailGlanceLoader.load(accountIds: [])
      answer = try MailNeedsMeList.answer(result.glance, stale: result.stale)
    } catch let refusal as MailNeedsMeList.Refusal {
      throw NativeError.message(refusal.message)
    } catch {
      throw NativeError.message(MailGlanceSpokenFailure.text(error))
    }
    return .result(
      value: MailNeedsYouEntity(answer), dialog: "\(MailNeedsMeList.dialog(answer))")
  }
}

/// Reads Mail's latest state, refreshes the widgets, and says when Mail last checked.
struct CheckMailNowIntent: AppIntent {
  static var title: LocalizedStringResource = "Check mail now"
  static var description = IntentDescription(
    "Get Mail's latest state from nohmi and refresh the Mail widgets.")
  static var openAppWhenRun = false

  func perform() async throws -> some IntentResult & ProvidesDialog {
    do {
      let result = try await MailGlanceLoader.load(accountIds: [])
      WidgetCenter.shared.reloadAllTimelines()
      let answer = MailGlanceText.needsYouSpoken(result.glance, now: Date())
      return .result(dialog: "\(result.stale ? "From the last check: " + answer : answer)")
    } catch {
      return .result(dialog: "\(MailGlanceSpokenFailure.text(error))")
    }
  }
}

/// Snoozes a conversation until a chosen time; it returns to the inbox then.
struct SnoozeThreadIntent: AppIntent {
  static var title: LocalizedStringResource = "Snooze thread"
  static var description = IntentDescription(
    "Snooze a conversation that needs your reply until a time you choose.")
  static var openAppWhenRun = false

  @Parameter(title: "Conversation", requestValueDialog: "Which conversation?")
  var conversation: MailReplyEntity

  @Parameter(title: "Until", requestValueDialog: "Until when?")
  var until: Date

  func perform() async throws -> some IntentResult & ProvidesDialog {
    guard until > Date() else {
      throw NativeError.message("Choose a time in the future.")
    }
    do {
      _ = try await MailGlanceLoader.authorized(
        path: "/v1/mail/threads/\(conversation.id)/snooze", method: "POST",
        body: try mailSnoozeBody(until: until))
    } catch {
      throw MailGlanceLoader.explained(error)
    }
    WidgetCenter.shared.reloadAllTimelines()
    let when = until.formatted(date: .abbreviated, time: .shortened)
    return .result(dialog: "Snoozed \(conversation.display) until \(when).")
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

/// `{"until": "2026-12-08T08:00:00Z"}` for `POST /v1/mail/threads/:id/snooze`.
func mailSnoozeBody(until: Date) throws -> Data {
  let formatter = ISO8601DateFormatter()
  formatter.formatOptions = [.withInternetDateTime]
  return try JSONEncoder().encode(["until": formatter.string(from: until)])
}
