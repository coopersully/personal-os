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

/// Answers the new-sender question. Screening out keeps their mail out of the inbox; nothing is
/// deleted, and Undo clears the answer.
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
    try await MailWidgetBackend.screen(address: address, decision: answer.decision)
    let answered = MailScreenAnswer(
      identity: MailWidgetBackend.identity ?? "", address: address, name: name,
      decision: answer.decision, answeredAt: Date())
    if !answered.identity.isEmpty { try? MailWidgetBackend.answers?.write(answered) }
    return .result(dialog: "\(answered.summary).")
  }
}

/// The widget's Undo: clears the answer so the question comes back.
struct UndoNewSenderAnswerIntent: AppIntent {
  static var title: LocalizedStringResource = "Undo new sender answer"
  static var isDiscoverable = false
  static var openAppWhenRun = false
  @Parameter(title: "Address") var address: String
  init() {}
  init(address: String) { self.address = address }
  func perform() async throws -> some IntentResult {
    try await MailWidgetBackend.screen(address: address, decision: nil)
    MailWidgetBackend.answers?.clear()
    return .result()
  }
}

struct MailNewSenderEntry: TimelineEntry {
  let date: Date
  let state: MailWidgetState
  var answer: MailScreenAnswer?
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
            state: first.state))
      }
      completion(Timeline(entries: entries, policy: .after(first.date.addingTimeInterval(15 * 60))))
    }
  }
  private func entry() async -> MailNewSenderEntry {
    let state = await MailWidgetBackend.state(accountIds: [])
    let answer = MailWidgetBackend.identity.flatMap { MailWidgetBackend.answers?.read(identity: $0) }
    return MailNewSenderEntry(date: Date(), state: state, answer: answer)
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

/// The layout, separate from WidgetKit's environment so it can be rendered and checked outside a
/// widget host. `interactive` is false only in those renders.
struct MailNewSenderContent: View {
  let entry: MailNewSenderEntry
  var interactive = true
  var body: some View {
    VStack(alignment: .leading, spacing: 6) {
      switch entry.state {
      case .ready(let glance, let stale):
        Text(MailScreeningText.heading(glance)).font(.headline)
          .foregroundStyle(MailWidgetBackend.mailAccent)
        if let sender = glance.nextNewSender {
          question(sender)
        } else {
          Spacer(minLength: 0)
          Text(glance.checkedAt == nil ? "Mail is still checking." : "No new senders.")
            .font(.title3.weight(.semibold))
          Spacer(minLength: 0)
        }
        footer(stale: stale)
      case .signedOut:
        heading
        Spacer(minLength: 0)
        Text("Open nohmi to sign in").font(.callout).foregroundStyle(.secondary)
        Spacer(minLength: 0)
      case .message(let text):
        heading
        Spacer(minLength: 0)
        Text(text).font(.callout).foregroundStyle(.secondary)
        Spacer(minLength: 0)
      }
    }
    .frame(maxWidth: .infinity, alignment: .leading)
  }
  private var heading: some View {
    Text("New sender").font(.headline).foregroundStyle(MailWidgetBackend.mailAccent)
  }
  @ViewBuilder private func question(_ sender: MailGlanceNewSender) -> some View {
    let named = sender.name?.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty == false
    let who = VStack(alignment: .leading, spacing: 1) {
      Text(named ? sender.name! : sender.address).font(.subheadline.weight(.semibold))
        .lineLimit(1)
      if named {
        Text(sender.address).font(.caption).foregroundStyle(.secondary).lineLimit(1)
      }
      Text(sender.subject).font(.caption).foregroundStyle(.secondary).lineLimit(1)
    }
    if interactive {
      Link(destination: MailWidgetBackend.threadURL(sender.threadId)) { who }
    } else {
      who
    }
    Spacer(minLength: 0)
    HStack(spacing: 8) {
      Text("Let them into your inbox?").font(.caption).foregroundStyle(.secondary).lineLimit(1)
      Spacer(minLength: 4)
      answerButton("No", sender, .screenOut)
      answerButton("Yes", sender, .letIn)
    }
  }
  @ViewBuilder private func answerButton(
    _ title: String, _ sender: MailGlanceNewSender, _ answer: MailSenderAnswerOption
  ) -> some View {
    let label = Text(title).font(.caption.weight(.semibold)).frame(minWidth: 28)
    if interactive {
      Button(
        intent: AnswerNewSenderIntent(address: sender.address, name: sender.name, answer: answer)
      ) { label }
      .buttonStyle(.bordered)
      .accessibilityLabel(answer == .letIn ? "Yes, let them in" : "No, screen them out")
    } else {
      label.padding(.horizontal, 8).padding(.vertical, 3)
        .background(.quaternary, in: Capsule())
    }
  }
  @ViewBuilder private func footer(stale: Bool) -> some View {
    if let answer = entry.answer {
      HStack(spacing: 6) {
        Text(answer.summary).font(.caption2).foregroundStyle(.secondary).lineLimit(1)
        if interactive {
          Button(intent: UndoNewSenderAnswerIntent(address: answer.address)) {
            Text("Undo").font(.caption2.weight(.semibold))
          }
          .buttonStyle(.plain)
          .foregroundStyle(MailWidgetBackend.mailAccent)
        }
      }
    } else if stale {
      Text("May be outdated").font(.caption2).foregroundStyle(.secondary)
    }
  }
}

struct MailNewSenderWidget: Widget {
  let kind = "app.personal-os.mail-new-sender"
  var body: some WidgetConfiguration {
    StaticConfiguration(kind: kind, provider: MailNewSenderProvider()) { entry in
      MailNewSenderContent(entry: entry)
        .containerBackground(.background, for: .widget)
        .widgetURL(MailWidgetBackend.mailURL)
    }
    .configurationDisplayName("New sender")
    .description("Let a new sender into your inbox, or screen them out, right from the widget.")
    .supportedFamilies([.systemMedium])
  }
}
