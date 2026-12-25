import AppIntents
import SwiftUI
import WidgetKit

// "Finances needs you": one proposed category, answered on the widget with Yes, No and Undo.
// Shared by the Mac widget bundle and the iPhone widget extension (apps/mobile/targets/widgets
// links this file). Each platform's `FinanceWidgetBackend` supplies the session, its requests and
// the answer store. Every button is bound to the question and session it was drawn for.

/// The widget's Yes and No. It files a charge under a category or leaves it alone; no money moves.
struct AnswerFinanceQuestionIntent: AppIntent {
  static var title: LocalizedStringResource = "Answer a Finances question from the widget"
  static var isDiscoverable = false
  static var openAppWhenRun = false
  static var authenticationPolicy: IntentAuthenticationPolicy = .requiresAuthentication
  @Parameter(title: "Question") var question: String
  @Parameter(title: "Yes") var accept: Bool
  @Parameter(title: "Session") var identity: String

  init() {}
  init(_ question: FinanceQuestion, accept: Bool, identity: String) {
    self.question = question.token
    self.accept = accept
    self.identity = identity
  }

  func perform() async throws -> some IntentResult {
    defer { WidgetCenter.shared.reloadAllTimelines() }
    guard let question = FinanceQuestion(token: question) else {
      throw FinanceQuestionFailure.changed
    }
    let answer = try await FinanceWidgetBackend.client(identity).answer(question, accept: accept)
    FinanceWidgetBackend.answers?.record(answer)
    // A category can change what's left to spend, so the other widgets read again.
    FinanceWidgetBackend.forgetGlance()
    return .result()
  }
}

/// The widget's Undo: reverses only the answer it was drawn for, while the server still allows it.
struct UndoFinanceAnswerIntent: AppIntent {
  static var title: LocalizedStringResource = "Undo a Finances answer"
  static var isDiscoverable = false
  static var openAppWhenRun = false
  static var authenticationPolicy: IntentAuthenticationPolicy = .requiresAuthentication
  @Parameter(title: "Question") var reviewId: String
  @Parameter(title: "Answer") var revision: String
  @Parameter(title: "Session") var identity: String

  init() {}
  init(_ answer: FinanceAnswer) {
    reviewId = answer.reviewId
    revision = answer.revision
    identity = answer.identity
  }

  func perform() async throws -> some IntentResult {
    defer { WidgetCenter.shared.reloadAllTimelines() }
    do {
      try await FinanceWidgetBackend.client(identity).undo(reviewId: reviewId, revision: revision)
    } catch let failure as FinanceQuestionFailure {
      // An answer that can't be undone stops offering it; an unconfirmed one keeps its button.
      if failure == .undoRefused || failure == .changed {
        FinanceWidgetBackend.answers?.clear(reviewId: reviewId, revision: revision)
      }
      throw failure
    }
    FinanceWidgetBackend.answers?.clear(reviewId: reviewId, revision: revision)
    FinanceWidgetBackend.forgetGlance()
    return .result()
  }
}

struct FinanceNeedsYouEntry: TimelineEntry {
  enum State: Equatable {
    case ready(FinanceNeedsYou)
    case message(FinanceEntry.Message)
  }
  let date: Date
  let display: State
  var answer: FinanceAnswer? = nil
  /// The session this was read for; its buttons answer only for that session. Only gallery
  /// previews render a question without one.
  var identity: String? = nil
  /// A queued entry is checked again when it is drawn, so a sign-out or opt-out since then wins.
  var state: State {
    guard let identity, identity != FinanceWidgetBackend.identity else { return display }
    return .message(FinanceWidgetBackend.changedSession)
  }
}

struct FinanceNeedsYouProvider: TimelineProvider {
  func placeholder(in context: Context) -> FinanceNeedsYouEntry {
    FinanceNeedsYouEntry(date: Date(), display: .ready(Self.sample))
  }
  func getSnapshot(in context: Context, completion: @escaping (FinanceNeedsYouEntry) -> Void) {
    if context.isPreview {
      completion(placeholder(in: context))
      return
    }
    Task { completion(await entry()) }
  }
  func getTimeline(
    in context: Context, completion: @escaping (Timeline<FinanceNeedsYouEntry>) -> Void
  ) {
    Task {
      let first = await entry()
      var entries = [first]
      // Undo disappears when the server stops allowing it.
      if let answer = first.answer {
        entries.append(
          FinanceNeedsYouEntry(date: answer.until, display: first.display, identity: first.identity)
        )
      }
      completion(
        Timeline(
          entries: entries, policy: .after(first.date.addingTimeInterval(FinanceProvider.refresh))))
    }
  }
  private func entry() async -> FinanceNeedsYouEntry {
    let identity: String
    do { identity = try FinanceWidgetBackend.requireIdentity() } catch {
      return FinanceNeedsYouEntry(
        date: Date(), display: .message(FinanceWidgetBackend.message(for: error)))
    }
    do {
      // A question is never shown from a cache: its buttons must match what the server would take.
      let client = FinanceWidgetBackend.client(identity)
      let read = try await client.read()
      if let saved = FinanceWidgetBackend.answers?.read(identity: identity),
        await !client.stands(saved)
      {
        FinanceWidgetBackend.answers?.clear(reviewId: saved.reviewId, revision: saved.revision)
      }
      let now = Date()
      return FinanceNeedsYouEntry(
        date: now, display: .ready(read),
        answer: FinanceWidgetBackend.answers?.read(identity: identity, now: now),
        identity: identity)
    } catch {
      return FinanceNeedsYouEntry(
        date: Date(), display: .message(FinanceWidgetBackend.message(for: error)))
    }
  }
  /// Gallery preview only; live entries never use it.
  static let sample = FinanceNeedsYou(
    question: FinanceQuestion(
      id: "sample", revision: "1", transactionRevision: "1", merchant: "Corner Market",
      amountCents: 4_210, currencyCode: "USD", direction: "expense", date: "2026-12-05",
      category: "Groceries", proposal: .init(type: "confirm_classification", categoryId: "sample")),
    openQuestions: 1)
}

/// The layout, separate from the provider so it can be rendered and checked outside a widget host.
struct FinanceNeedsYouContent: View {
  let entry: FinanceNeedsYouEntry
  private var hides: Bool { FinanceWidgetBackend.hidesAmountsWhenLocked }

  static func route(_ entry: FinanceNeedsYouEntry) -> FinanceWidgetRoute {
    if case .message(let message) = entry.state { return message.route }
    return .overview
  }

  var body: some View {
    switch entry.state {
    case .message(let message):
      WidgetPicture(story: .message(message.title, message.detail), family: .systemMedium)
    case .ready(let needsYou):
      if let question = needsYou.question {
        ask(question, open: needsYou.openQuestions)
      } else {
        WidgetPicture(
          story: .message(needsYou.emptyTitle, needsYou.emptyDetail, sky: .okay),
          family: .systemMedium
        ) { frame in
          if let answer = entry.answer { undo(answer, frame) }
        }
      }
    }
  }

  private func ask(_ question: FinanceQuestion, open: Int) -> some View {
    WidgetPicture(
      story: WidgetStory(
        title: open > 1 ? "\(open) quick ones" : "One quick one", sky: .okay,
        // The charge itself, as a receipt. An answer to undo takes its place.
        art: { [showsReceipt = entry.answer == nil] _, _ in
          showsReceipt ? WidgetArt.receipt(x: 24, y: 74) : []
        }),
      family: .systemMedium, wordsWidth: 126
    ) { frame in
      if let answer = entry.answer { undo(answer, frame) }
      WidgetQuestion(
        title: "Is \(question.merchant) \(question.category)?", detail: question.detail(),
        isPrivate: hides, frame: frame
      ) {
        button("No", "No, leave it as it is", question, accept: false, frame)
        button("Yes", "Yes, it is \(question.category)", question, accept: true, frame)
      }
    }
  }

  @ViewBuilder private func button(
    _ title: String, _ label: String, _ question: FinanceQuestion, accept: Bool,
    _ frame: WidgetFrame
  ) -> some View {
    let face = WidgetAnswer(
      title: title, color: accept ? Color(hex: 0x007f3d) : nil, frame: frame)
    if let identity = entry.identity {
      Button(intent: AnswerFinanceQuestionIntent(question, accept: accept, identity: identity)) {
        face
      }
      .buttonStyle(.plain)
      .accessibilityLabel(Text(label))
    } else {
      face
    }
  }

  private func undo(_ answer: FinanceAnswer, _ frame: WidgetFrame) -> some View {
    WidgetUndo(summary: answer.summary, frame: frame) {
      Button(intent: UndoFinanceAnswerIntent(answer)) { WidgetUndoLabel() }
        .buttonStyle(.plain)
        .accessibilityLabel(Text("Undo: \(answer.summary)"))
    }
    .privacySensitive(hides)
  }
}

struct FinanceNeedsYouWidget: Widget {
  let kind = "app.personal-os.finance-needs-you"
  var body: some WidgetConfiguration {
    StaticConfiguration(kind: kind, provider: FinanceNeedsYouProvider()) { entry in
      FinanceNeedsYouContent(entry: entry)
        .widgetURL(FinanceWidgetBackend.url(FinanceNeedsYouContent.route(entry)))
    }
    .configurationDisplayName("Finances needs you")
    .description("Answer one Finances question with Yes or No, right from the widget.")
    .supportedFamilies([.systemMedium])
    .contentMarginsDisabled()
  }
}
