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
  /// The person keeps that workspace out of this device's widgets.
  case turnedOff
  case unavailable
}

enum WidgetRead<Value> {
  /// `stale` is an earlier answer, because a fresh one could not be read.
  case ready(Value, stale: Bool)
  case failed(WidgetReadFailure)

  /// What may be drawn now. An answer belongs to whoever it was read for, so it goes when they are
  /// no longer signed in; only a gallery preview belongs to nobody.
  func shown(readFor person: String?, signedIn: String?, isPreview: Bool) -> WidgetRead {
    isPreview || (person != nil && person == signedIn) ? self : .failed(.signedOut)
  }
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
  /// Removes what `identity` read, and leaves an answer someone else has read since.
  func forget(_ identity: String) {
    struct Owner: Decodable { var identity: String }
    let files = try? FileManager.default.contentsOfDirectory(
      at: folder, includingPropertiesForKeys: nil)
    for file in files ?? [] {
      if let data = try? Data(contentsOf: file),
        let owner = try? JSONDecoder().decode(Owner.self, from: data), owner.identity != identity
      {
        continue
      }
      try? FileManager.default.removeItem(at: file)
    }
  }
  func remove(_ name: String) { try? FileManager.default.removeItem(at: file(name)) }
  func clear() { try? FileManager.default.removeItem(at: folder) }
}

struct WidgetReader<Value: Codable> {
  let name: String
  /// Who is signed in now.
  let identity: () -> String?
  let cache: WidgetAnswerCache?
  /// Why this widget may not read at all, such as a workspace turned off for widgets.
  var closed: () -> WidgetReadFailure? = { nil }
  /// Must send as exactly this person, and throw when they are no longer the one signed in.
  let fetch: (_ identity: String) async throws -> Value

  /// `expected` is who the answer will be labelled with, so it is never read as anyone else.
  func load(for expected: String?) async -> WidgetRead<Value> {
    guard let person = identity() else {
      cache?.clear()
      return .failed(.signedOut)
    }
    guard person == expected else { return .failed(.signedOut) }
    if let closed = closed() {
      cache?.remove(name)
      return .failed(closed)
    }
    var failure = WidgetReadFailure.unavailable
    do {
      let value = try await fetch(person)
      // Someone else may have kept an answer under this name already.
      if let gone = withdrawn(person) { return .failed(gone) }
      // Then kept first, checked second: a sign-out or a switch between the two is still seen.
      try? cache?.write(value, name, identity: person)
      if let gone = withdrawn(person) { return .failed(gone) }
      return .ready(value, stale: false)
    } catch let known as WidgetReadFailure {
      failure = known
    } catch {}
    if let gone = withdrawn(person) { return .failed(gone) }
    switch failure {
    case .signedOut: return .failed(failure)
    // An answer they may no longer read isn't kept.
    case .noAccess, .notFound, .turnedOff:
      cache?.remove(name)
      return .failed(failure)
    case .locked, .needsSetup, .unavailable:
      return cache?.read(name, identity: person).map { .ready($0, stale: true) } ?? .failed(failure)
    }
  }
  /// Whether `person` stopped being allowed this answer while it was read. Then none of it is kept.
  private func withdrawn(_ person: String) -> WidgetReadFailure? {
    guard identity() == person else {
      cache?.forget(person)
      return .signedOut
    }
    guard let closed = closed() else { return nil }
    cache?.remove(name)
    return closed
  }
}
