import AppIntents
import SwiftUI
import WidgetKit

// "New sender": the inbox's new-sender question, answered on the widget. Shared by the Mac widget
// bundle and the iPhone widget extension (apps/mobile/targets/widgets links this file). Each
// platform supplies `MailWidgetBackend`: how it reads the glance, answers a sender, and links.

/// What a Mail widget can show, whichever platform loaded it.
enum MailWidgetState {
  case ready(MailGlance, stale: Bool)
  case signedOut
  case message(String)
}

enum MailSenderAnswerOption: String, AppEnum {
  case letIn, screenOut
  static var typeDisplayRepresentation: TypeDisplayRepresentation = "Answer"
  static var caseDisplayRepresentations: [MailSenderAnswerOption: DisplayRepresentation] = [
    .letIn: "Let them in", .screenOut: "Screen them out",
  ]
  var decision: MailSenderDecision { self == .letIn ? .allowed : .blocked }
}

/// Answers the new-sender question for whoever is signed in: the Shortcuts action. Screening out
/// keeps their mail out of the inbox; nothing is deleted, and Undo clears the answer.
struct AnswerNewSenderIntent: AppIntent {
  static var title: LocalizedStringResource = "Answer a new sender"
  static var description = IntentDescription(
    "Let a new sender into your Mail inbox, or screen them out. Nothing is deleted.")
  static var openAppWhenRun = false

  @Parameter(title: "Address") var address: String
  @Parameter(title: "Name") var name: String?
  @Parameter(title: "Answer") var answer: MailSenderAnswerOption

  init() {}
  init(address: String, name: String?, answer: MailSenderAnswerOption) {
    self.address = address
    self.name = name
    self.answer = answer
  }

  static var parameterSummary: some ParameterSummary {
    Summary("\(\.$answer) \(\.$address)") { \.$name }
  }

  func perform() async throws -> some IntentResult & ProvidesDialog {
    .result(
      dialog: "\(try await answerNewSender(address, name: name, answer: answer, rendered: nil))")
  }
}

/// The widget's Yes and No: answers only for the account the widget showed, never for another
/// one signed in since.
struct AnswerNewSenderFromWidgetIntent: AppIntent {
  static var title: LocalizedStringResource = "Answer a new sender from the widget"
  static var isDiscoverable = false
  static var openAppWhenRun = false
  static var authenticationPolicy: IntentAuthenticationPolicy = .requiresAuthentication
  @Parameter(title: "Address") var address: String
  @Parameter(title: "Name") var name: String?
  @Parameter(title: "Answer") var answer: MailSenderAnswerOption
  @Parameter(title: "Account") var identity: String

  init() {}
  init(address: String, name: String?, answer: MailSenderAnswerOption, identity: String) {
    self.address = address
    self.name = name
    self.answer = answer
    self.identity = identity
  }

  func perform() async throws -> some IntentResult & ProvidesDialog {
    .result(
      dialog:
        "\(try await answerNewSender(address, name: name, answer: answer, rendered: identity))")
  }
}

/// Sends the answer, then records it under the identity it was applied for so the widget can offer
/// Undo. Returns what to say.
private func answerNewSender(
  _ address: String, name: String?, answer: MailSenderAnswerOption, rendered: String?
) async throws -> String {
  do {
    guard
      let identity = try await MailWidgetBackend.screen(
        address: address, decision: answer.decision, rendered: rendered)
    else {
      // Someone else signed in while it was sent: there is nothing to undo on their widget.
      return "Answered."
    }
    let answered = MailScreenAnswer(
      identity: identity, address: address, name: name, decision: answer.decision,
      answeredAt: Date())
    guard MailWidgetBackend.answers?.record(answered) ?? false else {
      return "\(answered.summary). Undo isn't available for this answer."
    }
    return "\(answered.summary)."
  } catch MailScreenFailure.switched {
    WidgetCenter.shared.reloadAllTimelines()
    throw MailScreenFailure.switched
  }
}

/// The widget's Undo: clears the answer so the question comes back, for the account that gave it.
struct UndoNewSenderAnswerIntent: AppIntent {
  static var title: LocalizedStringResource = "Undo new sender answer"
  static var isDiscoverable = false
  static var openAppWhenRun = false
  static var authenticationPolicy: IntentAuthenticationPolicy = .requiresAuthentication
  @Parameter(title: "Address") var address: String
  @Parameter(title: "Account") var identity: String
  @Parameter(title: "Answer") var answer: MailSenderAnswerOption
  @Parameter(title: "Answered at") var answeredAt: Date

  init() {}
  init(_ answer: MailScreenAnswer) {
    address = answer.address
    identity = answer.identity
    self.answer = answer.decision == .allowed ? .letIn : .screenOut
    answeredAt = answer.answeredAt
  }
  func perform() async throws -> some IntentResult {
    do {
      _ = try await MailWidgetBackend.screen(address: address, decision: nil, rendered: identity)
    } catch MailScreenFailure.switched {
      WidgetCenter.shared.reloadAllTimelines()
      throw MailScreenFailure.switched
    }
    // Only this answer's record: a newer answer keeps its own Undo.
    MailWidgetBackend.answers?.clear(
      ifStill: MailScreenAnswer(
        identity: identity, address: address, name: nil, decision: answer.decision,
        answeredAt: answeredAt))
    return .result()
  }
}

struct MailNewSenderEntry: TimelineEntry {
  let date: Date
  let state: MailWidgetState
  var answer: MailScreenAnswer?
  /// The account this entry was read for; its buttons answer only for that account.
  var identity: String?
}

struct MailNewSenderProvider: TimelineProvider {
  func placeholder(in context: Context) -> MailNewSenderEntry {
    MailNewSenderEntry(date: Date(), state: .ready(Self.sample, stale: false))
  }
  func getSnapshot(in context: Context, completion: @escaping (MailNewSenderEntry) -> Void) {
    if context.isPreview { return completion(placeholder(in: context)) }
    Task { completion(await entry()) }
  }
  func getTimeline(in context: Context, completion: @escaping (Timeline<MailNewSenderEntry>) -> Void) {
    Task {
      let first = await entry()
      var entries = [first]
      // Undo disappears when its window closes.
      if let answer = first.answer {
        entries.append(
          MailNewSenderEntry(
            date: answer.answeredAt.addingTimeInterval(MailScreenAnswer.undoWindow),
            state: first.state, identity: first.identity))
      }
      completion(Timeline(entries: entries, policy: .after(first.date.addingTimeInterval(15 * 60))))
    }
  }
  private func entry(retry: Bool = true) async -> MailNewSenderEntry {
    let identity = MailWidgetBackend.identity
    let state = await MailWidgetBackend.state(accountIds: [])
    // A switch while the glance loaded: read again for the new account rather than mix the two.
    if MailWidgetBackend.identity != identity, retry { return await entry(retry: false) }
    guard let identity, MailWidgetBackend.identity == identity else {
      return MailNewSenderEntry(date: Date(), state: .signedOut)
    }
    let answer = MailWidgetBackend.answers?.read(identity: identity)
    return MailNewSenderEntry(date: Date(), state: state, answer: answer, identity: identity)
  }
  static let sample = MailGlance(
    version: 1, accounts: [], needsReply: [], waitingOn: [],
    nextNewSender: MailGlanceNewSender(
      threadId: "sample", name: "Jacob Ortiz", address: "jacob@landlord.example",
      subject: "Lease renewal", receivedAt: ISO8601DateFormatter().string(from: Date())),
    counts: MailGlanceCounts(needReply: 0, waiting: 0, newSenders: 1, handledToday: 0),
    checkedAt: ISO8601DateFormatter().string(from: Date()),
    generatedAt: ISO8601DateFormatter().string(from: Date()))
}

/// The layout, separate from the provider so it can be rendered and checked outside a widget host.
struct MailNewSenderContent: View {
  let entry: MailNewSenderEntry
  var body: some View {
    switch entry.state {
    case .message(let message): WidgetPicture(story: .mail(message), family: .systemMedium)
    case .signedOut: WidgetPicture(story: .mailSignedOut, family: .systemMedium)
    case .ready(let glance, let stale):
      if let sender = glance.nextNewSender {
        ask(sender, glance, stale: stale)
      } else {
        WidgetPicture(story: MailStory.newSender(glance, stale: stale), family: .systemMedium) {
          frame in
          if let answer = entry.answer { undo(answer, frame) }
        }
      }
    }
  }

  private func ask(_ sender: MailGlanceNewSender, _ glance: MailGlance, stale: Bool) -> some View {
    var story = MailStory.newSender(glance, stale: stale)
    // The answer to undo takes the envelope's place.
    if entry.answer != nil { story.art = { _, _ in [] } }
    return WidgetPicture(story: story, family: .systemMedium, wordsWidth: 126) { frame in
      if let answer = entry.answer { undo(answer, frame) }
      let name = MailStory.senderName(sender)
      WidgetQuestion(
        title: "Hear from \(name)?",
        detail: name == sender.address ? sender.subject : sender.address,
        secondDetail: name == sender.address ? nil : sender.subject, frame: frame
      ) {
        answerButton("No", sender, .screenOut, frame)
        answerButton("Yes", sender, .letIn, frame)
      }
    }
  }

  @ViewBuilder private func answerButton(
    _ title: String, _ sender: MailGlanceNewSender, _ answer: MailSenderAnswerOption,
    _ frame: WidgetFrame
  ) -> some View {
    let face = WidgetAnswer(
      title: title, color: answer == .letIn ? Color(hex: 0xd4005a) : nil, frame: frame)
    if let identity = entry.identity {
      Button(
        intent: AnswerNewSenderFromWidgetIntent(
          address: sender.address, name: sender.name, answer: answer, identity: identity)
      ) { face }
      .buttonStyle(.plain)
      .accessibilityLabel(answer == .letIn ? "Yes, let them in" : "No, screen them out")
    } else {
      face
    }
  }

  private func undo(_ answer: MailScreenAnswer, _ frame: WidgetFrame) -> some View {
    WidgetUndo(summary: answer.summary, frame: frame) {
      Button(intent: UndoNewSenderAnswerIntent(answer)) { WidgetUndoLabel() }
        .buttonStyle(.plain)
        .accessibilityLabel(Text("Undo: \(answer.summary)"))
    }
  }

  /// The question opens the message itself.
  static func url(_ entry: MailNewSenderEntry) -> URL {
    if case .ready(let glance, _) = entry.state, let sender = glance.nextNewSender {
      return MailWidgetBackend.threadURL(sender.threadId)
    }
    return MailWidgetBackend.mailURL
  }
}

struct MailNewSenderWidget: Widget {
  let kind = "app.personal-os.mail-new-sender"
  var body: some WidgetConfiguration {
    StaticConfiguration(kind: kind, provider: MailNewSenderProvider()) { entry in
      MailNewSenderContent(entry: entry)
        .widgetURL(MailNewSenderContent.url(entry))
    }
    .configurationDisplayName("New sender")
    .description("Let a new sender into your inbox, or screen them out, right from the widget.")
    .supportedFamilies([.systemMedium])
    .contentMarginsDisabled()
  }
}
