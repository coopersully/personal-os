import Foundation

extension TodayChecklistLoader {
  static var live: TodayChecklistLoader {
    let cache = MailWidgetSession.appGroup
      .flatMap { FileManager.default.containerURL(forSecurityApplicationGroupIdentifier: $0) }
      .map(TodayChecklistCache.init)
    return TodayChecklistLoader(
      identity: { MailWidgetSession.identity },
      access: { MailWidgetSession.read(expecting: $0) },
      cache: cache, send: sendRequest)
  }

  private static func sendRequest(_ base: URLRequest, _ credentials: MailWidgetSession.Credentials)
    async throws -> (Data, HTTPURLResponse)
  {
    var request = base
    request.timeoutInterval = min(15, base.timeoutInterval)
    request.setValue("Session \(credentials.token)", forHTTPHeaderField: "Authorization")
    request.setValue("application/json", forHTTPHeaderField: "Accept")
    let configuration = URLSessionConfiguration.ephemeral
    configuration.httpCookieStorage = nil
    configuration.urlCache = nil
    configuration.timeoutIntervalForResource = min(20, base.timeoutInterval)
    let session = URLSession(
      configuration: configuration, delegate: RefuseChecklistRedirects(), delegateQueue: nil)
    defer { session.invalidateAndCancel() }
    let (data, response) = try await session.data(for: request)
    guard let response = response as? HTTPURLResponse else {
      throw NativeError.message("nohmi did not respond")
    }
    return (data, response)
  }
}

/// The session's Authorization header never follows a redirect to another origin.
private final class RefuseChecklistRedirects: NSObject, URLSessionTaskDelegate {
  func urlSession(
    _ session: URLSession, task: URLSessionTask,
    willPerformHTTPRedirection response: HTTPURLResponse, newRequest request: URLRequest,
    completionHandler: @escaping (URLRequest?) -> Void
  ) { completionHandler(nil) }
}
