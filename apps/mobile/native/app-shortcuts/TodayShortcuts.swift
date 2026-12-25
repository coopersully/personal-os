import AppIntents
import UIKit
import WidgetKit

// Today's Siri phrases and Shortcuts actions, built into the app (plugins/with-app-shortcuts.cjs).
// Siri reads only: nothing here answers a yes/no by voice. A locked iPhone hears counts only
// unless the person turned on "Show titles on lock screen" (TodayWidgetSettings).

extension TodaySessionReader.Result {
  fileprivate func spoken(_ kind: Speech) throws -> String {
    let consent = TodayWidgetSettings.showTitlesWhenLocked
    let answer = speech(kind, titlesWhenLocked: consent)
    try validate()
    if locked && consent && !TodayWidgetSettings.showTitlesWhenLocked {
      throw TodayReadFailure.unavailable
    }
    return answer
  }

  fileprivate func validate() throws {
    try session.requireCurrent(NohmiWidgetAPI.current)
    guard glance.isCurrent(at: Date()) else { throw TodayReadFailure.unavailable }
    switch MailWidgetSession.read(expecting: session.identity) {
    case .signedIn: break
    case .locked where locked: break
    default: throw TodayReadFailure.unavailable
    }
    try session.requireCurrent(NohmiWidgetAPI.current)
  }
}

/// "What needs me today in nohmi?": the verdict and up to three items, without opening the app.
struct WhatNeedsMeTodayIntent: AppIntent {
  static var title: LocalizedStringResource = "What needs me today?"
  static var description = IntentDescription(
    "Hear Today's verdict and up to three things that need you.")
  static var openAppWhenRun = false

  func perform() async throws -> some IntentResult & ProvidesDialog {
    do {
      let result = try await TodayGlanceLoader.load()
      let answer = try result.spoken(.needsYou)
      return .result(dialog: "\(answer)")
    } catch {
      return .result(dialog: "\(TodayGlanceSpokenFailure.text(error))")
    }
  }
}

/// "Play my nohmi briefing": about twenty seconds of verdict, items, next event, money and
/// what was handled. The automation walkthrough in Settings uses this shortcut.
struct PlayBriefingIntent: AppIntent {
  static var title: LocalizedStringResource = "Play my briefing"
  static var description = IntentDescription("Hear a short spoken briefing of your day.")
  static var openAppWhenRun = false

  func perform() async throws -> some IntentResult & ProvidesDialog {
    do {
      let result = try await TodayGlanceLoader.load()
      let answer = try result.spoken(.briefing)
      return .result(dialog: "\(answer)")
    } catch {
      return .result(dialog: "\(TodayGlanceSpokenFailure.text(error))")
    }
  }
}

/// "Add to nohmi": app-wide capture. With no agent to route it, it lands in the Tasks inbox (a
/// task created with no list). Siri asks for the words: App Shortcut phrases cannot carry free text.
struct AddToNohmiIntent: AppIntent {
  static var title: LocalizedStringResource = "Add to nohmi"
  static var description = IntentDescription("Capture something. It lands in your Tasks inbox.")
  static var openAppWhenRun = false
  static var authenticationPolicy: IntentAuthenticationPolicy = .requiresAuthentication

  @Parameter(title: "What to add", requestValueDialog: "What should I add?")
  var text: String

  func perform() async throws -> some IntentResult & ProvidesDialog {
    let words = text.trimmingCharacters(in: .whitespacesAndNewlines)
    let title = String(words.prefix(240))
    guard !title.isEmpty else { return .result(dialog: "There was nothing to add.") }
    var body: [String: Any] = ["title": title, "idempotencyKey": UUID().uuidString.lowercased()]
    // A title holds 240 characters, so a longer thought keeps all its words in the notes.
    if words.count > 240 { body["notes"] = words }
    do {
      _ = try await NohmiWidgetAPI.write("/v1/tasks", body: body)
      WidgetCenter.shared.reloadAllTimelines()
      return .result(dialog: "Added to your Tasks inbox.")
    } catch {
      switch error {
      case NohmiWidgetAPI.Failure.signedOut, NohmiWidgetAPI.Failure.locked:
        return .result(dialog: "\(TodayGlanceSpokenFailure.text(error))")
      default: return .result(dialog: "nohmi couldn't add that right now.")
      }
    }
  }
}

// MARK: - Shortcuts actions (no phrases; found in the Shortcuts app)

/// The spoken briefing as text, for automations such as "Speak Text" when the alarm stops.
struct GetTodayBriefingIntent: AppIntent {
  static var title: LocalizedStringResource = "Get Today briefing"
  static var description = IntentDescription(
    "Today's briefing as text: verdict, items, next event and money.")
  static var openAppWhenRun = false

  func perform() async throws -> some IntentResult & ReturnsValue<String> & ProvidesDialog {
    let result = try await TodayGlanceLoader.load()
    let answer = try result.spoken(.briefing)
    return .result(value: answer, dialog: "\(answer)")
  }
}

/// How many things need the person. A stale glance still reports what it knows; its verdict
/// line ("Last checked 6:10") says it is not a clear.
struct GetNeedsYouCountIntent: AppIntent {
  static var title: LocalizedStringResource = "Get needs-you count"
  static var description = IntentDescription("How many things need you today.")
  static var openAppWhenRun = false

  func perform() async throws -> some IntentResult & ReturnsValue<Int> & ProvidesDialog {
    let result = try await TodayGlanceLoader.load()
    let line = TodayGlanceText.verdictLine(result.glance)
    try result.validate()
    return .result(value: result.glance.verdict.count, dialog: "\(line)")
  }
}

/// Opens Today on the ritual that is due.
struct StartCheckInIntent: AppIntent {
  static var title: LocalizedStringResource = "Start check-in"
  static var description = IntentDescription("Open nohmi to your morning or evening check-in.")
  static var openAppWhenRun = true

  @MainActor
  func perform() async throws -> some IntentResult {
    await UIApplication.shared.open(todayCheckInURL)
    return .result()
  }
}
