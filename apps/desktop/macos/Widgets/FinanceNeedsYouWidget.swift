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

/// The layout, separate from WidgetKit's environment so it can be rendered and checked outside a
/// widget host.
struct FinanceNeedsYouContent: View {
  let entry: FinanceNeedsYouEntry
  private var hides: Bool { FinanceWidgetBackend.hidesAmountsWhenLocked }

  static func route(_ entry: FinanceNeedsYouEntry) -> FinanceWidgetRoute {
    if case .message(let message) = entry.state { return message.route }
    return .overview
  }

  var body: some View {
    VStack(alignment: .leading, spacing: 4) {
      switch entry.state {
      case .ready(let needsYou):
        heading(needsYou.heading)
        if let question = needsYou.question {
          ask(question)
        } else {
          note(needsYou.emptyTitle, needsYou.emptyDetail)
        }
        if let answer = entry.answer { undo(answer) }
      case .message(let message):
        heading("Needs you")
        note(message.title, message.detail)
      }
    }
    .frame(maxWidth: .infinity, maxHeight: .infinity, alignment: .topLeading)
  }

  private func heading(_ text: String) -> some View {
    Text(text).font(.caption.weight(.semibold)).foregroundStyle(FinanceWidgetBackend.accent)
      .lineLimit(1)
  }

  @ViewBuilder private func ask(_ question: FinanceQuestion) -> some View {
    VStack(alignment: .leading, spacing: 1) {
      Text(question.merchant).font(.headline)
        .foregroundStyle(FinanceWidgetBackend.foreground).lineLimit(1)
      Text(question.detail()).font(.caption.monospacedDigit())
        .foregroundStyle(FinanceWidgetBackend.secondary).lineLimit(1)
    }
    .privacySensitive(hides)
    .accessibilityElement(children: .combine)
    Spacer(minLength: 0)
    HStack(spacing: 8) {
      Text("Is this \(question.category)?").font(.callout).lineLimit(2).minimumScaleFactor(0.8)
        .privacySensitive(hides)
      Spacer(minLength: 4)
      button("No", "No, leave it as it is", question, accept: false)
      button("Yes", "Yes, it is \(question.category)", question, accept: true)
    }
  }

  @ViewBuilder private func button(
    _ title: String, _ label: String, _ question: FinanceQuestion, accept: Bool
  ) -> some View {
    let text = Text(title).font(.caption.weight(.semibold)).frame(minWidth: 28)
    if let identity = entry.identity {
      Button(intent: AnswerFinanceQuestionIntent(question, accept: accept, identity: identity)) {
        text
      }
      .buttonStyle(.bordered)
      .accessibilityLabel(Text(label))
    } else {
      text.padding(.horizontal, 8).padding(.vertical, 3).background(.quaternary, in: Capsule())
    }
  }

  @ViewBuilder private func note(_ title: String, _ detail: String) -> some View {
    VStack(alignment: .leading, spacing: 2) {
      Text(title).font(.headline).foregroundStyle(FinanceWidgetBackend.foreground).lineLimit(2)
      Text(detail).font(.caption).foregroundStyle(FinanceWidgetBackend.secondary).lineLimit(2)
    }
    .accessibilityElement(children: .combine)
    Spacer(minLength: 0)
  }

  private func undo(_ answer: FinanceAnswer) -> some View {
    HStack(spacing: 6) {
      Text(answer.summary).font(.caption2).foregroundStyle(.secondary).lineLimit(1)
        .privacySensitive(hides)
      Button(intent: UndoFinanceAnswerIntent(answer)) {
        Text("Undo").font(.caption2.weight(.semibold))
      }
      .buttonStyle(.plain)
      .foregroundStyle(FinanceWidgetBackend.accent)
      .accessibilityLabel(Text("Undo: \(answer.summary)"))
    }
  }
}

struct FinanceNeedsYouWidget: Widget {
  let kind = "app.personal-os.finance-needs-you"
  var body: some WidgetConfiguration {
    StaticConfiguration(kind: kind, provider: FinanceNeedsYouProvider()) { entry in
      FinanceNeedsYouContent(entry: entry)
        .containerBackground(.background, for: .widget)
        .widgetURL(FinanceWidgetBackend.url(FinanceNeedsYouContent.route(entry)))
    }
    .configurationDisplayName("Finances needs you")
    .description("Answer one Finances question with Yes or No, right from the widget.")
    .supportedFamilies([.systemMedium])
  }
}
