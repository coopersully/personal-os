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
  static let hideRitualStepsKey = "ritualHideStepsOnLockScreen"
  /// "Show ritual steps on lock screen": on unless the person turned it off, or it can't be read.
  static var showRitualSteps: Bool {
    guard let defaults = MailWidgetSession.appGroup.flatMap({ UserDefaults(suiteName: $0) })
    else { return false }
    return defaults.string(forKey: hideRitualStepsKey) != "1"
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
  typealias Failure = TodayReadFailure

  static var defaults: UserDefaults? {
    MailWidgetSession.appGroup.flatMap { UserDefaults(suiteName: $0) }
  }

  static var current: TodaySession? {
    guard let defaults, let generation = defaults.string(forKey: "todaySessionGeneration"),
      UUID(uuidString: generation) != nil, let identity = MailWidgetSession.identity,
      generation == defaults.string(forKey: "todaySessionGeneration"),
      generation != defaults.string(forKey: "todayRejectedGeneration")
    else { return nil }
    return TodaySession(identity: identity, generation: generation)
  }

  static func write(
    _ path: String, body: [String: Any], rendered: String? = nil,
    decision: TodayScheduleDecision? = nil
  ) async throws -> (session: TodaySession, data: Data) {
    guard let session = current else { throw Failure.signedOut }
    try session.requireCurrent(current, rendered: rendered)
    if rendered != nil || decision != nil {
      guard rendered != nil,
        let glance = TodayWidgetSettings.cache?.read(identity: session.cacheKey),
        glance.isCurrent(at: Date())
      else { throw Failure.unavailable }
      if let decision, !decision.isPending(in: glance) { throw Failure.unavailable }
    }
    return (session, try await request("POST", path, body: body, as: session))
  }

  /// One request as `owner`, by default the person signed in now. A read that is refused ends the
  /// widgets' session, except where an account may simply not have that workspace.
  static func request(
    _ method: String, _ path: String, body: [String: Any]? = nil, as owner: TodaySession? = nil,
    refusalEndsSession: Bool = true
  ) async throws -> Data {
    guard let session = owner ?? current else { throw Failure.signedOut }
    switch MailWidgetSession.read(expecting: session.identity) {
    case .signedIn(let credentials):
      return try await send(
        method, path, body: body, owner: session, credentials: credentials,
        refusalEndsSession: refusalEndsSession)
    case .signedOut: throw Failure.signedOut
    case .locked: throw Failure.locked
    case .unavailable: throw Failure.unavailable
    }
  }

  static func send(
    _ method: String, _ path: String, body: [String: Any]? = nil,
    owner: TodaySession, credentials: MailWidgetSession.Credentials,
    refusalEndsSession: Bool = true
  ) async throws -> Data {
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
    try owner.requireCurrent(current)
    let (data, response) = try await session.data(for: request)
    try owner.requireCurrent(current)
    guard let response = response as? HTTPURLResponse else {
      throw NativeError.message("nohmi did not respond")
    }
    if response.statusCode == 401
      || (method == "GET" && response.statusCode == 403 && refusalEndsSession)
    {
      defaults?.set(owner.generation, forKey: "todayRejectedGeneration")
      WidgetCenter.shared.reloadAllTimelines()
      throw Failure.signedOut
    }
    guard (200..<300).contains(response.statusCode), data.count <= 1024 * 1024 else {
      let message = "nohmi could not finish that (\(response.statusCode))"
      throw RefusedRequest(status: response.statusCode, message: message)
        ?? NativeError.message(message) as Error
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
  static func load() async throws -> TodaySessionReader.Result {
    if MailWidgetSession.identity == nil {
      TodayWidgetSettings.cache?.clear()
      throw TodayReadFailure.signedOut
    }
    let result = try await TodaySessionReader(
      current: { NohmiWidgetAPI.current },
      access: { MailWidgetSession.read(expecting: $0) },
      cache: TodayWidgetSettings.cache, now: Date.init,
      fetch: { owner, credentials in
        let data = try await NohmiWidgetAPI.send(
          "GET", "/v1/today/glance", owner: owner, credentials: credentials)
        return try TodayGlance.decodeResponse(data)
      }
    ).load()
    try result.session.requireCurrent(NohmiWidgetAPI.current)
    return result
  }

  static func acted(on recordId: String, session: TodaySession) throws {
    try session.requireCurrent(NohmiWidgetAPI.current)
    TodayWidgetSettings.cache?.remove(recordId: recordId, identity: session.cacheKey)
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
  @Parameter(title: "Session") var generation: String
  init() {}
  init(generation: String, kind: String, recordId: String) {
    self.kind = kind
    self.generation = generation
    self.recordId = recordId
  }
  func perform() async throws -> some IntentResult {
    let id = try NohmiWidgetAPI.segment(recordId)
    let session: TodaySession
    switch kind {
    case "task":
      (session, _) = try await NohmiWidgetAPI.write(
        "/v1/tasks/\(id)/complete", body: [:], rendered: generation)
    case "reminder":
      (session, _) = try await NohmiWidgetAPI.write(
        "/v1/reminders/\(id)/complete", body: ["completed": true], rendered: generation)
    default: throw NativeError.message("Open nohmi to finish this one.")
    }
    try TodayGlanceLoader.acted(on: recordId, session: session)
    return .result()
  }
}

/// Answers only the schedule proposal and revision that supplied the widget buttons.
struct AnswerTodayDecisionIntent: AppIntent {
  static var title: LocalizedStringResource = "Answer a Today decision"
  static var isDiscoverable = false
  static var authenticationPolicy: IntentAuthenticationPolicy = .requiresAuthentication
  @Parameter(title: "Workspace") var workspace: String
  @Parameter(title: "Decision") var recordId: String
  @Parameter(title: "Yes") var accept: Bool
  @Parameter(title: "Session") var generation: String
  @Parameter(title: "Revision") var expectedRevision: String?
  init() {}
  init(generation: String, decision: TodayScheduleDecision, accept: Bool) {
    self.workspace = decision.workspace
    self.generation = generation
    self.recordId = decision.recordId
    self.expectedRevision = decision.expectedRevision
    self.accept = accept
  }
  func perform() async throws -> some IntentResult {
    guard
      let decision = TodayScheduleDecision(
        workspace: workspace, recordId: recordId, expectedRevision: expectedRevision)
    else { throw NativeError.message("Open nohmi to answer this one.") }
    let confirmed = try await decision.answer(
      accept: accept,
      write: { body in
        let (session, data) = try await NohmiWidgetAPI.write(
          "/v1/decisions/schedule/\(decision.workspace)/\(decision.recordId)/answer",
          body: body, rendered: generation, decision: decision)
        try session.requireCurrent(NohmiWidgetAPI.current)
        return data
      },
      reload: { WidgetCenter.shared.reloadAllTimelines() })
    guard confirmed else { throw NativeError.message("Open nohmi to check this decision.") }
    return .result()
  }
}
