import Foundation
import Security

// Built into both the iPhone app and its widget extension (`_shared`). The app's JavaScript writes
// the session handoff (src/features/widgets/mail-widget-session.ios.ts); widgets and Siri read it
// here. Keep the service, account and key names in step with that file.

func parseDate(_ raw: String?) -> Date? {
  guard let raw else { return nil }
  let f = ISO8601DateFormatter()
  f.formatOptions = [.withInternetDateTime, .withFractionalSeconds]
  if let result = f.date(from: raw) { return result }
  f.formatOptions = [.withInternetDateTime]
  return f.date(from: raw)
}

enum NativeError: LocalizedError {
  case message(String)
  var errorDescription: String? {
    switch self {
    case .message(let s): return s
    }
  }
}

/// The signed-in session the app shares with its widgets. The token sits in the shared Keychain
/// group, readable only while the iPhone is unlocked; the identity marker sits in the App Group so
/// a locked widget can still find this person's cached glance.
enum MailWidgetSession {
  /// expo-secure-store appends ":no-auth" to the service of items saved without authentication.
  static let service = "app.personal-os.widget-session:no-auth"
  static let account = "current"
  static let identityKey = "mailGlanceIdentity"

  static var appGroup: String? { info("PersonalOsAppGroup") }
  static var keychainGroup: String? { info("PersonalOsKeychainAccessGroup") }
  private static func info(_ key: String) -> String? {
    guard let value = Bundle.main.object(forInfoDictionaryKey: key) as? String,
      !value.isEmpty, !value.contains("$(")
    else { return nil }
    return value
  }

  struct Credentials: Decodable {
    var origin: String
    var token: String
  }
  enum Access {
    case signedIn(Credentials)
    case signedOut
    /// The iPhone is locked, so the Keychain will not release the token.
    case locked
    case unavailable
  }

  /// `origin|sha256(token)`, written by the app at sign-in and removed at sign-out.
  static var identity: String? {
    appGroup.flatMap { UserDefaults(suiteName: $0)?.string(forKey: identityKey) }
  }

  static func read() -> Access {
    guard let keychainGroup else { return .unavailable }
    let query: [String: Any] = [
      kSecClass as String: kSecClassGenericPassword,
      kSecAttrService as String: service,
      kSecAttrAccount as String: Data(account.utf8),
      kSecAttrAccessGroup as String: keychainGroup,
      kSecReturnData as String: true,
      kSecMatchLimit as String: kSecMatchLimitOne,
    ]
    var item: CFTypeRef?
    switch SecItemCopyMatching(query as CFDictionary, &item) {
    case errSecSuccess:
      guard let data = item as? Data,
        let credentials = try? JSONDecoder().decode(Credentials.self, from: data),
        let origin = canonicalWidgetOrigin(credentials.origin), !credentials.token.isEmpty
      else { return .signedOut }
      // The app writes the token, then the marker: until they agree a switch is midway, and
      // nothing may be read or cached under the marked person.
      guard
        MailWidgetIdentity.matches(
          identity, origin: origin, token: credentials.token, normalize: canonicalWidgetOrigin)
      else { return .unavailable }
      return .signedIn(Credentials(origin: origin, token: credentials.token))
    case errSecItemNotFound: return .signedOut
    case errSecInteractionNotAllowed: return .locked
    default: return .unavailable
    }
  }

  static var cache: MailGlanceCache? {
    appGroup
      .flatMap { FileManager.default.containerURL(forSecurityApplicationGroupIdentifier: $0) }
      .map(MailGlanceCache.init)
  }
}

/// An HTTPS origin, or HTTP on loopback for local development; anything else is refused.
func canonicalWidgetOrigin(_ raw: String) -> String? {
  guard let c = URLComponents(string: raw), let scheme = c.scheme?.lowercased(),
    let host = c.host?.lowercased(), c.user == nil, c.password == nil, c.query == nil,
    c.fragment == nil, c.path.isEmpty || c.path == "/",
    scheme == "https" || (scheme == "http" && ["localhost", "127.0.0.1", "[::1]", "::1"].contains(host))
  else { return nil }
  return "\(scheme)://\(c.percentEncodedHost ?? host)\(c.port.map { ":\($0)" } ?? "")"
}

/// Opens a thread in the app: the same route Mail notifications use. `reply` opens a reply to it,
/// and `draft` a saved draft on it, for review; the app never sends from a link.
func mailThreadURL(_ threadId: String, reply: Bool = false, draft: String? = nil) -> URL {
  var c = URLComponents()
  c.scheme = "personal-os"
  c.host = "mail"
  c.queryItems = [
    URLQueryItem(name: "mailThread", value: threadId),
    URLQueryItem(name: "notification", value: "widget"),
  ]
  if reply { c.queryItems?.append(URLQueryItem(name: "reply", value: "1")) }
  if let draft { c.queryItems?.append(URLQueryItem(name: "mailDraft", value: draft)) }
  return c.url ?? URL(string: "personal-os://mail")!
}
let mailInboxURL = URL(string: "personal-os://mail")!

/// Reads the Mail glance for widgets and Siri, falling back to the last glance this person read
/// when the request fails or the iPhone is locked.
enum MailGlanceLoader {
  enum Failure: Error {
    case signedOut
    /// Locked with nothing cached yet.
    case locked
    case unavailable(String)
    /// None of the requested accounts is connected any more.
    case notFound
  }
  struct Result {
    var glance: MailGlance
    /// True when this is a cached glance because a fresh one could not be read.
    var stale: Bool
  }

  /// With no accounts chosen, follows the current Focus's account filter unless `followFocus` is
  /// false. A Focus naming only accounts that are gone falls back to every account.
  static func load(accountIds: [String], followFocus: Bool = true) async throws -> Result {
    if accountIds.isEmpty, followFocus, !MailFocus.accountIds.isEmpty {
      do {
        return try await load(accountIds: MailFocus.accountIds, followFocus: false)
      } catch Failure.notFound {
        return try await load(accountIds: [], followFocus: false)
      }
    }
    guard let identity = MailWidgetSession.identity else {
      // Signed out: forget what the last person's widgets showed.
      MailWidgetSession.cache?.clear()
      throw Failure.signedOut
    }
    let cache = MailWidgetSession.cache
    let cached = cache?.read(identity: identity, accountIds: accountIds)
    let credentials: MailWidgetSession.Credentials
    switch MailWidgetSession.read() {
    case .signedIn(let value): credentials = value
    case .signedOut: throw Failure.signedOut
    case .locked:
      if let cached { return Result(glance: cached, stale: true) }
      throw Failure.locked
    case .unavailable:
      if let cached { return Result(glance: cached, stale: true) }
      throw Failure.unavailable("Open nohmi to finish setting up widgets.")
    }
    do {
      let glance = try await fetch(credentials, accountIds: accountIds)
      // A sign-out or switch while the request ran must not publish this glance.
      guard MailWidgetSession.identity == identity else { throw Failure.signedOut }
      try? cache?.write(glance, identity: identity, accountIds: accountIds)
      return Result(glance: glance, stale: false)
    } catch Failure.signedOut {
      throw Failure.signedOut
    } catch Failure.notFound where !accountIds.isEmpty {
      throw Failure.notFound
    } catch {
      // Signed out or switched while the request ran: the old person's glance is not shown.
      let current = MailWidgetSession.identity
      if let cached = MailWidgetIdentity.fallback(cached, readFor: identity, now: current) {
        return Result(glance: cached, stale: true)
      }
      if current != identity { throw Failure.signedOut }
      throw Failure.unavailable(error.localizedDescription)
    }
  }

  private static func fetch(_ credentials: MailWidgetSession.Credentials, accountIds: [String])
    async throws -> MailGlance
  {
    var query: [URLQueryItem] = []
    if !accountIds.isEmpty {
      query = [URLQueryItem(name: "accountIds", value: accountIds.joined(separator: ","))]
    }
    let data = try await send(credentials, path: "/v1/mail/glance", query: query)
    return try MailGlance.decode(data)
  }

  /// Answers the new-sender question; a nil decision clears the answer.
  static func screen(address: String, decision: MailSenderDecision?) async throws {
    switch MailWidgetSession.read() {
    case .signedIn(let credentials):
      _ = try await send(
        credentials, path: "/v1/mail/senders/screen", method: "PUT",
        body: mailScreenBody(address: address, decision: decision))
    case .locked: throw NativeError.message("Unlock your iPhone to answer")
    case .signedOut: throw NativeError.message("Open nohmi and sign in")
    case .unavailable: throw NativeError.message("Open nohmi to finish setting up widgets")
    }
  }

  /// A request with the shared session, for the app's Siri intents.
  static func authorized(path: String, method: String = "GET", body: Data? = nil) async throws
    -> Data
  {
    switch MailWidgetSession.read() {
    case .signedIn(let credentials):
      return try await send(credentials, path: path, method: method, body: body)
    case .locked: throw NativeError.message("Unlock your iPhone to continue")
    case .signedOut: throw Failure.signedOut
    case .unavailable: throw NativeError.message("Open nohmi to finish setting up")
    }
  }

  private static func send(
    _ credentials: MailWidgetSession.Credentials, path: String, query: [URLQueryItem] = [],
    method: String = "GET", body: Data? = nil
  ) async throws -> Data {
    guard var c = URLComponents(string: credentials.origin + path) else {
      throw NativeError.message("Invalid nohmi server")
    }
    if !query.isEmpty { c.queryItems = query }
    guard let url = c.url else { throw NativeError.message("Invalid nohmi server") }
    var request = URLRequest(url: url)
    request.httpMethod = method
    request.timeoutInterval = 15
    request.setValue("Session \(credentials.token)", forHTTPHeaderField: "Authorization")
    request.setValue("application/json", forHTTPHeaderField: "Accept")
    if let body {
      request.setValue("application/json", forHTTPHeaderField: "Content-Type")
      request.httpBody = body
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
    if response.statusCode == 404 { throw Failure.notFound }
    guard (200..<300).contains(response.statusCode), data.count <= 1024 * 1024 else {
      throw NativeError.message("nohmi could not complete this (\(response.statusCode))")
    }
    return data
  }
}

/// The session's Authorization header never follows a redirect to another origin.
private final class RefuseRedirects: NSObject, URLSessionTaskDelegate {
  func urlSession(
    _ session: URLSession, task: URLSessionTask,
    willPerformHTTPRedirection response: HTTPURLResponse, newRequest request: URLRequest,
    completionHandler: @escaping (URLRequest?) -> Void
  ) { completionHandler(nil) }
}

/// The spoken answers' wording when no glance could be read.
enum MailGlanceSpokenFailure {
  static func text(_ error: Error) -> String {
    switch error {
    case MailGlanceLoader.Failure.signedOut: return "Open nohmi and sign in to check Mail."
    case MailGlanceLoader.Failure.locked: return "Unlock your iPhone so nohmi can check Mail."
    default: return "nohmi couldn't check Mail right now."
    }
  }
}
