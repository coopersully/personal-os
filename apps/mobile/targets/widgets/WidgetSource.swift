import Foundation

/// The iPhone side of the widgets shared with the Mac that read their own page (HabitsWidget.swift,
/// NotesWidgets.swift): Today's session, for exactly the person each answer was read for.
enum WidgetSource {
  static var identity: String? { NohmiWidgetAPI.current?.cacheKey }

  /// An iPhone has no switch that keeps a workspace out of its widgets.
  static var habitsClosed: WidgetReadFailure? { nil }

  /// Nor one that keeps a workspace's decisions out. Nil is every workspace.
  static var decisionsVisible: Set<String>? { nil }
  static var decisionsClosed: WidgetReadFailure? { nil }

  static func reader<Value: Codable>(
    _ name: String, closed: @escaping () -> WidgetReadFailure? = { nil },
    fetch: @escaping (String) async throws -> Value
  ) -> WidgetReader<Value> {
    WidgetReader(
      name: name, identity: { identity },
      cache: MailWidgetSession.appGroup
        .flatMap { FileManager.default.containerURL(forSecurityApplicationGroupIdentifier: $0) }
        .map(WidgetAnswerCache.init), closed: closed, fetch: fetch)
  }

  static func send(
    _ method: String, _ path: String, body: [String: Any]? = nil, as rendered: String
  ) async throws -> Data {
    guard let session = NohmiWidgetAPI.current, session.cacheKey == rendered else {
      throw WidgetReadFailure.signedOut
    }
    do {
      return try await NohmiWidgetAPI.request(
        method, path, body: body, as: session, refusalEndsSession: false)
    } catch TodayReadFailure.signedOut {
      throw WidgetReadFailure.signedOut
    } catch TodayReadFailure.locked {
      throw WidgetReadFailure.locked
    } catch let refused as RefusedRequest where method == "GET" {
      throw refused.status == 403
        ? WidgetReadFailure.noAccess : refused.status == 404 ? .notFound : .unavailable
    }
  }

  static func url(_ place: WidgetPlace) -> URL {
    switch place {
    case .page(let path): return todayLinkURL(path)
    case .habits: return URL(string: "personal-os://tasks/habits")!
    case .habit(let id): return link("personal-os://task-habit", id: id)
    case .notes: return URL(string: "personal-os://notes")!
    case .note(let id): return link("personal-os://notes/page", id: id)
    }
  }
  private static func link(_ root: String, id: String) -> URL {
    var c = URLComponents(string: root)!
    c.queryItems = [URLQueryItem(name: "id", value: id)]
    return c.url!
  }
}
