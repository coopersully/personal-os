import SwiftUI

/// The iPhone side of the widgets shared with the Mac (MailNewSenderWidget.swift).
enum MailWidgetBackend {
  static var mailAccent: Color { Color("MailAccent") }
  static var mailURL: URL { mailInboxURL }
  static func threadURL(_ threadId: String) -> URL { mailThreadURL(threadId) }
  /// Opens a reply on the thread for review; nothing is sent.
  static func nudgeURL(_ threadId: String) -> URL { mailThreadURL(threadId, reply: true) }
  static var identity: String? { MailWidgetSession.identity }
  static var answers: MailScreenAnswerStore? {
    MailWidgetSession.appGroup
      .flatMap { FileManager.default.containerURL(forSecurityApplicationGroupIdentifier: $0) }
      .map(MailScreenAnswerStore.init)
  }

  static func state(accountIds: [String]) async -> MailWidgetState {
    do {
      let result = try await MailGlanceLoader.load(accountIds: accountIds)
      return .ready(result.glance, stale: result.stale)
    } catch MailGlanceLoader.Failure.signedOut {
      return .signedOut
    } catch MailGlanceLoader.Failure.locked {
      return .message("Unlock to check Mail")
    } catch {
      return .message("Mail isn't available right now")
    }
  }

  /// Answers for `rendered` (the widget's account) or, with none, whoever is signed in. Returns
  /// the identity the answer was applied for, or nil if the account changed meanwhile.
  static func screen(address: String, decision: MailSenderDecision?, rendered: String?)
    async throws -> String?
  {
    try await MailGlanceLoader.screen(address: address, decision: decision, rendered: rendered)
  }
}
