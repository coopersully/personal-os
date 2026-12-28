import Foundation

// How a widget reads one answer from nohmi: a fresh one, or the last one this person read. Shared by
// the Mac and iPhone widgets that load their own page (Habits, Notes). Foundation only; each
// platform supplies who is signed in and how a request is sent (WidgetSource).

enum WidgetReadFailure: Error {
  case signedOut, locked
  /// This account can't see that workspace.
  case noAccess
  /// The page is gone.
  case notFound
  /// nohmi has to be opened once on this device.
  case needsSetup
  case unavailable
}

enum WidgetRead<Value> {
  /// `stale` is an earlier answer, because a fresh one could not be read.
  case ready(Value, stale: Bool)
  case failed(WidgetReadFailure)
}

/// The last answers one signed-in person read, one file each, in the App Group.
struct WidgetAnswerCache {
  let container: URL
  private var folder: URL { container.appendingPathComponent("personal-os-widget-answers-v1") }
  private func file(_ name: String) -> URL { folder.appendingPathComponent(name + ".json") }
  private struct Entry<Value: Codable>: Codable {
    var identity: String
    var value: Value
  }
  func read<Value: Codable>(_ name: String, identity: String) -> Value? {
    guard let data = try? Data(contentsOf: file(name)), data.count <= 512 * 1024,
      let entry = try? JSONDecoder().decode(Entry<Value>.self, from: data),
      entry.identity == identity
    else { return nil }
    return entry.value
  }
  func write<Value: Codable>(_ value: Value, _ name: String, identity: String) throws {
    try FileManager.default.createDirectory(at: folder, withIntermediateDirectories: true)
    let data = try JSONEncoder().encode(Entry(identity: identity, value: value))
    try data.write(
      to: file(name), options: [.atomic, .completeFileProtectionUntilFirstUserAuthentication])
  }
  func remove(_ name: String) { try? FileManager.default.removeItem(at: file(name)) }
  func clear() { try? FileManager.default.removeItem(at: folder) }
}

struct WidgetReader<Value: Codable> {
  let name: String
  /// Who is signed in now.
  let identity: () -> String?
  let cache: WidgetAnswerCache?
  /// Must send as exactly this person, and throw when they are no longer the one signed in.
  let fetch: (_ identity: String) async throws -> Value

  func load() async -> WidgetRead<Value> {
    guard let person = identity() else {
      cache?.clear()
      return .failed(.signedOut)
    }
    var failure = WidgetReadFailure.unavailable
    do {
      let value = try await fetch(person)
      guard identity() == person else { return .failed(.signedOut) }
      try? cache?.write(value, name, identity: person)
      return .ready(value, stale: false)
    } catch let known as WidgetReadFailure {
      failure = known
    } catch {}
    guard identity() == person else { return .failed(.signedOut) }
    switch failure {
    case .signedOut: return .failed(failure)
    // An answer they may no longer read isn't kept.
    case .noAccess, .notFound:
      cache?.remove(name)
      return .failed(failure)
    case .locked, .needsSetup, .unavailable:
      return cache?.read(name, identity: person).map { .ready($0, stale: true) } ?? .failed(failure)
    }
  }
}
