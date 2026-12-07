import AppIntents
import Foundation
import WidgetKit

// Today's half of the widget and Siri plumbing, built into both the app and the widget extension
// (`_shared`). It reuses Mail's session handoff (MailWidgetSession): the same Keychain token, the
// same App Group identity marker and the same refusal to follow redirects.

/// Settings the app writes to the App Group for widgets and Siri
/// (src/features/widgets/today-widget-settings.ios.ts). Keep the key in step with that file.
enum TodayWidgetSettings {
  static let showTitlesKey = "todayShowTitlesOnLockScreen"
  /// "Show titles on lock screen": off unless the person turned it on in the app.
  static var showTitlesWhenLocked: Bool {
    MailWidgetSession.appGroup
      .flatMap { UserDefaults(suiteName: $0)?.string(forKey: showTitlesKey) } == "1"
  }
  static var cache: TodayGlanceCache? {
    MailWidgetSession.appGroup
      .flatMap { FileManager.default.containerURL(forSecurityApplicationGroupIdentifier: $0) }
      .map(TodayGlanceCache.init)
  }
}

/// Calls the nohmi API with the session the app shared. Only while the iPhone is unlocked: the
/// Keychain does not release the token otherwise.
enum NohmiWidgetAPI {
  enum Failure: Error {
    case signedOut
    case locked
    case unavailable(String)
  }

  static func credentials() throws -> MailWidgetSession.Credentials {
    switch MailWidgetSession.read() {
    case .signedIn(let value): return value
    case .signedOut: throw Failure.signedOut
    case .locked: throw Failure.locked
    case .unavailable: throw Failure.unavailable("Open nohmi to finish setting up widgets.")
    }
  }

  static func send(
    _ method: String, _ path: String, body: [String: Any]? = nil,
    credentials: MailWidgetSession.Credentials? = nil
  ) async throws -> Data {
    let credentials = try credentials ?? Self.credentials()
    guard path.hasPrefix("/v1/"), let url = URL(string: credentials.origin + path) else {
      throw NativeError.message("Invalid nohmi server")
    }
    var request = URLRequest(url: url)
    request.httpMethod = method
    request.timeoutInterval = 15
    request.setValue("Session \(credentials.token)", forHTTPHeaderField: "Authorization")
    request.setValue("application/json", forHTTPHeaderField: "Accept")
    if let body {
      request.setValue("application/json", forHTTPHeaderField: "Content-Type")
      request.httpBody = try JSONSerialization.data(withJSONObject: body)
    }
    let configuration = URLSessionConfiguration.ephemeral
    configuration.httpCookieStorage = nil
    configuration.urlCache = nil
    configuration.timeoutIntervalForResource = 20
    let session = URLSession(
      configuration: configuration, delegate: RefuseRedirects(), delegateQueue: nil)
    defer { session.invalidateAndCancel() }
    let (data, response) = try await session.data(for: request)
    guard let response = response as? HTTPURLResponse else {
      throw NativeError.message("nohmi did not respond")
    }
    if response.statusCode == 401 { throw Failure.signedOut }
    guard (200..<300).contains(response.statusCode), data.count <= 1024 * 1024 else {
      throw NativeError.message("nohmi could not finish that (\(response.statusCode))")
    }
    return data
  }

  /// A path segment for a record ID the glance gave us; anything else is refused.
  static func segment(_ id: String) throws -> String {
    guard id.range(of: #"^[A-Za-z0-9_.:-]{1,200}$"#, options: .regularExpression) != nil,
      id.contains(where: { $0 != "." })
    else { throw NativeError.message("That item can't be changed from here.") }
    return id
  }
}

/// Reads the Today glance for widgets and Siri, falling back to the last glance this person read
/// when the request fails or the iPhone is locked.
enum TodayGlanceLoader {
  struct Result {
    var glance: TodayGlance
    /// True when this is a cached glance because a fresh one could not be read.
    var stale: Bool
    /// True when the iPhone is locked: titles stay hidden unless the person opted in.
    var locked: Bool
    var showTitles: Bool { !locked || TodayWidgetSettings.showTitlesWhenLocked }
  }

  static func load() async throws -> Result {
    guard let identity = MailWidgetSession.identity else {
      // Signed out: forget what the last person's widgets showed.
      TodayWidgetSettings.cache?.clear()
      throw NohmiWidgetAPI.Failure.signedOut
    }
    let cache = TodayWidgetSettings.cache
    let cached = cache?.read(identity: identity)
    let credentials: MailWidgetSession.Credentials
    do {
      credentials = try NohmiWidgetAPI.credentials()
    } catch NohmiWidgetAPI.Failure.locked {
      if let cached { return Result(glance: cached.asCached(now: Date()), stale: true, locked: true) }
      throw NohmiWidgetAPI.Failure.locked
    } catch NohmiWidgetAPI.Failure.unavailable(let message) {
      if let cached { return Result(glance: cached.asCached(now: Date()), stale: true, locked: false) }
      throw NohmiWidgetAPI.Failure.unavailable(message)
    }
    do {
      let data = try await NohmiWidgetAPI.send("GET", "/v1/today/glance", credentials: credentials)
      let glance = try TodayGlance.decodeResponse(data)
      // A sign-out or switch while the request ran must not publish this glance.
      guard MailWidgetSession.identity == identity else { throw NohmiWidgetAPI.Failure.signedOut }
      try? cache?.write(glance, identity: identity)
      return Result(glance: glance, stale: false, locked: false)
    } catch NohmiWidgetAPI.Failure.signedOut {
      throw NohmiWidgetAPI.Failure.signedOut
    } catch {
      if let cached { return Result(glance: cached.asCached(now: Date()), stale: true, locked: false) }
      throw NohmiWidgetAPI.Failure.unavailable(error.localizedDescription)
    }
  }

  /// After acting on a row: hide it from the cache and ask every widget to refresh.
  static func acted(on recordId: String) {
    if let identity = MailWidgetSession.identity {
      TodayWidgetSettings.cache?.remove(recordId: recordId, identity: identity)
    }
    WidgetCenter.shared.reloadAllTimelines()
  }
}

/// The spoken answers' wording when no glance could be read.
enum TodayGlanceSpokenFailure {
  static func text(_ error: Error) -> String {
    switch error {
    case NohmiWidgetAPI.Failure.signedOut: return "Open nohmi and sign in to see your day."
    case NohmiWidgetAPI.Failure.locked: return "Unlock your iPhone so nohmi can check your day."
    default: return "nohmi couldn't check your day right now."
    }
  }
}

// MARK: - Interactive widget actions (iOS 17 Button(intent:))

/// Checks off a task or reminder from the medium widget. Writes to Tasks through its own API.
struct CompleteTodayItemIntent: AppIntent {
  static var title: LocalizedStringResource = "Check off a Today item"
  static var isDiscoverable = false
  static var authenticationPolicy: IntentAuthenticationPolicy = .requiresAuthentication
  @Parameter(title: "Kind") var kind: String
  @Parameter(title: "Record") var recordId: String
  init() {}
  init(kind: String, recordId: String) {
    self.kind = kind
    self.recordId = recordId
  }
  func perform() async throws -> some IntentResult {
    let id = try NohmiWidgetAPI.segment(recordId)
    switch kind {
    case "task": _ = try await NohmiWidgetAPI.send("POST", "/v1/tasks/\(id)/complete", body: [:])
    case "reminder":
      _ = try await NohmiWidgetAPI.send(
        "POST", "/v1/reminders/\(id)/complete", body: ["completed": true])
    default: throw NativeError.message("Open nohmi to finish this one.")
    }
    TodayGlanceLoader.acted(on: recordId)
    return .result()
  }
}

/// Answers a yes/no schedule decision from the medium widget. Only rows the glance marks
/// `yes_no` (agent-proposed schedule moves) offer it.
struct AnswerTodayDecisionIntent: AppIntent {
  static var title: LocalizedStringResource = "Answer a Today decision"
  static var isDiscoverable = false
  static var authenticationPolicy: IntentAuthenticationPolicy = .requiresAuthentication
  @Parameter(title: "Workspace") var workspace: String
  @Parameter(title: "Decision") var recordId: String
  @Parameter(title: "Yes") var accept: Bool
  init() {}
  init(workspace: String, recordId: String, accept: Bool) {
    self.workspace = workspace
    self.recordId = recordId
    self.accept = accept
  }
  func perform() async throws -> some IntentResult {
    guard workspace == "tasks" || workspace == "calendar" else {
      throw NativeError.message("Open nohmi to answer this one.")
    }
    let id = try NohmiWidgetAPI.segment(recordId)
    _ = try await NohmiWidgetAPI.send(
      "POST", "/v1/decisions/schedule/\(workspace)/\(id)/answer",
      body: ["choice": accept ? "accept" : "decline"])
    TodayGlanceLoader.acted(on: recordId)
    return .result()
  }
}
