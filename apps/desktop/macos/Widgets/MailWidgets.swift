import AppIntents
import Foundation
import SwiftUI
import WidgetKit

// "Needs you": who needs a reply, by name, longest first. No unread count, no red badge; an
// empty widget is the success state. Every row opens its own conversation.

/// Reads the Mail glance with the desktop app's signed-in session, falling back to the last
/// glance this identity read when the request fails.
enum MailGlanceSource {
  enum Failure: Error { case signedOut, needsKeychain, unavailable(String) }
  struct Result {
    var glance: MailGlance
    /// True when this is a cached glance because the latest request failed.
    var stale: Bool
  }

  static var cache: MailGlanceCache? { SharedSnapshotStore.container.map(MailGlanceCache.init) }

  static func load(accountIds: [String]) async throws -> Result {
    guard let snapshot = SharedSnapshotStore.read() else { throw Failure.signedOut }
    let cached = cache?.read(identity: snapshot.identity, accountIds: accountIds)
    do {
      let origin = try canonicalOrigin(snapshot.serverUrl)
      guard let group = SessionKeychain.accessGroup, !group.isEmpty,
        let token = try SessionKeychain.getCurrent(origin)
      else { throw Failure.needsKeychain }
      var path = "/v1/mail/glance"
      if !accountIds.isEmpty {
        var c = URLComponents()
        c.queryItems = [URLQueryItem(name: "accountIds", value: accountIds.joined(separator: ","))]
        path += "?" + (c.percentEncodedQuery ?? "")
      }
      let json = try await WidgetTransport(account: snapshot.accountId).request(
        origin: origin, path: path, token: token)
      let glance = try MailGlance.decode(JSONSerialization.data(withJSONObject: json))
      // A sign-out or account switch while the request ran must not publish this glance.
      guard SharedSnapshotStore.read()?.identity == snapshot.identity else {
        throw Failure.signedOut
      }
      try? cache?.write(glance, identity: snapshot.identity, accountIds: accountIds)
      return Result(glance: glance, stale: false)
    } catch Failure.signedOut {
      throw Failure.signedOut
    } catch {
      // Signed out or switched while the request ran: the old person's glance is not shown.
      let current = SharedSnapshotStore.read()?.identity
      if let cached = MailWidgetIdentity.fallback(cached, readFor: snapshot.identity, now: current)
      {
        return Result(glance: cached, stale: true)
      }
      if current != snapshot.identity { throw Failure.signedOut }
      if case Failure.needsKeychain = error { throw error }
      throw Failure.unavailable(error.localizedDescription)
    }
  }
}

struct MailAccountEntity: AppEntity {
  static var typeDisplayRepresentation: TypeDisplayRepresentation = "Mail account"
  static var defaultQuery = MailAccountQuery()
  var id: String
  var label: String
  var email: String?
  var displayRepresentation: DisplayRepresentation {
    DisplayRepresentation(
      title: "\(label)", subtitle: email.map { LocalizedStringResource(stringLiteral: $0) })
  }
}
struct MailAccountQuery: EntityQuery {
  func accounts() async -> [MailAccountEntity] {
    guard let result = try? await MailGlanceSource.load(accountIds: []) else { return [] }
    return result.glance.accounts.map { MailAccountEntity(id: $0.id, label: $0.label, email: $0.email) }
  }
  func entities(for identifiers: [String]) async throws -> [MailAccountEntity] {
    let all = await accounts()
    // Keep a chosen account by ID even when offline, so the configuration is not lost.
    return identifiers.map { id in
      all.first { $0.id == id } ?? MailAccountEntity(id: id, label: "Mail account", email: nil)
    }
  }
  func suggestedEntities() async throws -> [MailAccountEntity] { await accounts() }
}

struct MailNeedsYouConfiguration: WidgetConfigurationIntent {
  static var title: LocalizedStringResource = "Needs you"
  static var description = IntentDescription(
    "Who needs a reply. Choose accounts to include; none chosen means every Mail account.")
  @Parameter(title: "Accounts") var accounts: [MailAccountEntity]?
  var accountIds: [String] { (accounts ?? []).map(\.id).sorted() }
}

struct MailNeedsYouEntry: TimelineEntry {
  enum State {
    case ready(MailGlance, stale: Bool)
    case signedOut
    case needsKeychain
    case unavailable
  }
  let date: Date
  let state: State
}

struct MailNeedsYouProvider: AppIntentTimelineProvider {
  func placeholder(in context: Context) -> MailNeedsYouEntry {
    MailNeedsYouEntry(date: Date(), state: .ready(Self.sample, stale: false))
  }
  func snapshot(for configuration: MailNeedsYouConfiguration, in context: Context) async
    -> MailNeedsYouEntry
  {
    if context.isPreview { return placeholder(in: context) }
    return await entry(for: configuration)
  }
  func timeline(for configuration: MailNeedsYouConfiguration, in context: Context) async
    -> Timeline<MailNeedsYouEntry>
  {
    let first = await entry(for: configuration)
    let now = first.date
    // Re-render the "how long" labels while waiting for the next fetch.
    let entries = [first] + [5, 10].map {
      MailNeedsYouEntry(date: now.addingTimeInterval(Double($0) * 60), state: first.state)
    }
    return Timeline(entries: entries, policy: .after(now.addingTimeInterval(15 * 60)))
  }
  private func entry(for configuration: MailNeedsYouConfiguration) async -> MailNeedsYouEntry {
    let now = Date()
    do {
      let result = try await MailGlanceSource.load(accountIds: configuration.accountIds)
      return MailNeedsYouEntry(date: now, state: .ready(result.glance, stale: result.stale))
    } catch MailGlanceSource.Failure.signedOut {
      return MailNeedsYouEntry(date: now, state: .signedOut)
    } catch MailGlanceSource.Failure.needsKeychain {
      return MailNeedsYouEntry(date: now, state: .needsKeychain)
    } catch {
      return MailNeedsYouEntry(date: now, state: .unavailable)
    }
  }
  static let sample = MailGlance(
    version: 1, accounts: [],
    needsReply: [
      MailGlanceNeedsReply(
        threadId: "sample-1", accountId: "", from: MailGlancePerson(name: "Grant", address: ""),
        subject: "Saturday plans", waitingSince: ISO8601DateFormatter().string(
          from: Date().addingTimeInterval(-2 * 86400)), reason: nil, draftReady: false),
      MailGlanceNeedsReply(
        threadId: "sample-2", accountId: "", from: MailGlancePerson(name: "Jacob", address: ""),
        subject: "Lease renewal", waitingSince: ISO8601DateFormatter().string(
          from: Date().addingTimeInterval(-5 * 3600)), reason: nil, draftReady: true),
    ], waitingOn: [], nextNewSender: nil,
    counts: MailGlanceCounts(needReply: 2, waiting: 2, newSenders: 0, handledToday: 45),
    checkedAt: ISO8601DateFormatter().string(from: Date()),
    generatedAt: ISO8601DateFormatter().string(from: Date()))
}

struct MailNeedsYouView: View {
  let entry: MailNeedsYouEntry
  @Environment(\.widgetFamily) private var family
  private var state: MailWidgetState {
    switch entry.state {
    case .ready(let glance, let stale): return .ready(glance, stale: stale)
    case .signedOut: return .signedOut
    case .needsKeychain: return .message("Open nohmi to finish setting up widgets")
    case .unavailable: return .message("Mail isn't available right now")
    }
  }
  var body: some View {
    MailNeedsYouContent(state: state, now: entry.date, family: family)
      .widgetURL(MailNeedsYouContent.url(state, family: family))
  }
}

struct MailNeedsYouWidget: Widget {
  var body: some WidgetConfiguration {
    AppIntentConfiguration(
      kind: "app.personal-os.desktop.mail-needs-you", intent: MailNeedsYouConfiguration.self,
      provider: MailNeedsYouProvider()
    ) { MailNeedsYouView(entry: $0) }
    .configurationDisplayName("Needs you")
    .description("Who needs a reply, by name and longest waiting first.")
    .supportedFamilies([.systemSmall, .systemMedium, .systemLarge])
    .contentMarginsDisabled()
  }
}

// Siri and Shortcuts. These answer in a dialog without opening nohmi, and never send mail.
// They are plain actions, not App Shortcuts: an app may register at most 10 spoken phrases, shared
// by all of nohmi, and Mail's two ("What needs me in nohmi?", "Draft a reply to…") belong to an
// app target that can declare an AppShortcutsProvider, which this widget bundle is not.

struct WhatNeedsMeIntent: AppIntent {
  static var title: LocalizedStringResource = "What needs me?"
  static var description = IntentDescription(
    "Hear who needs a reply in nohmi Mail, longest waiting first, without opening nohmi.")
  static var openAppWhenRun = false
  func perform() async throws -> some IntentResult & ProvidesDialog {
    .result(dialog: IntentDialog(stringLiteral: await MailIntentAnswer.needsYou()))
  }
}

struct WhoAmIWaitingOnIntent: AppIntent {
  static var title: LocalizedStringResource = "Who am I waiting on?"
  static var description = IntentDescription(
    "Hear who owes you a reply in nohmi Mail, longest first, without opening nohmi.")
  static var openAppWhenRun = false
  func perform() async throws -> some IntentResult & ProvidesDialog {
    .result(dialog: IntentDialog(stringLiteral: await MailIntentAnswer.waitingOn()))
  }
}

enum MailIntentAnswer {
  static func needsYou() async -> String {
    await answer { result, now in
      let line = MailGlanceText.needsYouSpoken(result.glance, now: now)
      return result.stale ? "From the last check: " + line : line
    }
  }
  static func waitingOn() async -> String {
    await answer { result, now in
      let line = MailGlanceText.waitingOnSpoken(result.glance, now: now)
      return result.stale ? "From the last check: " + line : line
    }
  }
  private static func answer(_ speak: (MailGlanceSource.Result, Date) -> String) async -> String {
    do {
      return speak(try await MailGlanceSource.load(accountIds: []), Date())
    } catch MailGlanceSource.Failure.signedOut {
      return "Sign in to nohmi first."
    } catch MailGlanceSource.Failure.needsKeychain {
      return "Open nohmi once to finish setting up Siri for Mail."
    } catch {
      return "nohmi couldn't check Mail right now."
    }
  }
}

/// The Mac side of the widgets shared with the iPhone (MailNewSenderWidget.swift).
enum MailWidgetBackend {
  static var mailURL: URL { widgetRoute("/mail") }
  static func threadURL(_ threadId: String) -> URL { widgetRoute(mailThreadPath(threadId)) }
  /// Opens a reply on the thread, as the web app's `compose=reply` does; nothing is sent.
  static func nudgeURL(_ threadId: String) -> URL {
    var c = URLComponents()
    c.path = "/mail"
    c.queryItems = [
      URLQueryItem(name: "thread", value: threadId), URLQueryItem(name: "compose", value: "reply"),
    ]
    return widgetRoute(c.string ?? "/mail")
  }
  static var identity: String? { SharedSnapshotStore.read()?.identity }
  static var answers: MailScreenAnswerStore? {
    SharedSnapshotStore.container.map(MailScreenAnswerStore.init)
  }

  static func state(accountIds: [String]) async -> MailWidgetState {
    do {
      let result = try await MailGlanceSource.load(accountIds: accountIds)
      return .ready(result.glance, stale: result.stale)
    } catch MailGlanceSource.Failure.signedOut {
      return .signedOut
    } catch MailGlanceSource.Failure.needsKeychain {
      return .message("Open nohmi to finish setting up widgets")
    } catch {
      return .message("Mail isn't available right now")
    }
  }

  /// Answers for `rendered` (the widget's account) or, with none, whoever is signed in. Returns
  /// the identity the answer was applied for, or nil if the account changed meanwhile. The Mac
  /// identity is the server and account, but the Keychain token is per server, so the server
  /// confirms whose token it is before anything is written.
  static func screen(address: String, decision: MailSenderDecision?, rendered: String?)
    async throws -> String?
  {
    try await MailScreenRequest(
      identity: { SharedSnapshotStore.read()?.identity },
      credentials: { captured -> (account: String, origin: String, token: String) in
        guard let snapshot = SharedSnapshotStore.read(), snapshot.identity == captured else {
          throw MailScreenFailure.switched
        }
        let origin = try canonicalOrigin(snapshot.serverUrl)
        guard let token = try SessionKeychain.getCurrent(origin) else {
          throw NativeError.message("Open nohmi to finish setting up widgets")
        }
        return (snapshot.accountId, origin, token)
      },
      confirm: { session in
        let me = try await WidgetTransport(account: session.account).request(
          origin: session.origin, path: "/v1/me", token: session.token)
        return mailSignedInAccountId(me) == session.account
      },
      send: { session, body in
        _ = try await WidgetTransport(account: session.account).request(
          origin: session.origin, path: "/v1/mail/senders/screen", token: session.token,
          method: "PUT", body: body)
      }
    ).run(address: address, decision: decision, rendered: rendered)
  }
}
