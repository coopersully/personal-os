import Darwin
import Foundation
import Security
import WidgetKit

enum SessionKeychain {
  private static let previousService = "app.personal-os.desktop.session"
  static let service = "app.personal-os.desktop.session.v2"
  static var accessGroup: String? {
    Bundle.main.object(forInfoDictionaryKey: "PersonalOsKeychainAccessGroup") as? String
  }
  private static func query(_ server: String, service: String) throws -> [String: Any] {
    var q: [String: Any] = [
      kSecClass as String: kSecClassGenericPassword, kSecAttrService as String: service,
      kSecAttrAccount as String: try canonicalOrigin(server),
    ]
    if let group = accessGroup, !group.isEmpty, !group.contains("$(") {
      q[kSecAttrAccessGroup as String] = group
    }
    return q
  }
  private static func read(_ server: String, service: String) throws -> String? {
    var q = try query(server, service: service)
    q[kSecReturnData as String] = true
    q[kSecMatchLimit as String] = kSecMatchLimitOne
    var result: CFTypeRef?
    let status = SecItemCopyMatching(q as CFDictionary, &result)
    if status == errSecItemNotFound { return nil }
    try check(status)
    guard let data = result as? Data, let token = String(data: data, encoding: .utf8) else {
      throw NativeError.message("Invalid Keychain session data")
    }
    return token
  }
  static func getCurrent(_ server: String) throws -> String? {
    try read(server, service: service)
  }
  static func get(_ server: String) throws -> String? {
    if let current = try getCurrent(server) { return current }
    return try SharedSnapshotStore.credentialLock {
      try migrateCredential(
        readCurrent: { try getCurrent(server) },
        readPrevious: { try read(server, service: previousService) },
        writeCurrent: { try setUnlocked(server, value: $0) },
        removePrevious: { try remove(server, service: previousService) })
    }
  }
  static func migrateCredential(
    readCurrent: () throws -> String?, readPrevious: () throws -> String?,
    writeCurrent: (String) throws -> Void, removePrevious: () throws -> Void
  ) throws -> String? {
    if let current = try readCurrent() { return current }
    guard let previous = try readPrevious() else { return nil }
    try writeCurrent(previous)
    guard try readCurrent() == previous else {
      throw NativeError.message("Could not verify the updated Keychain session")
    }
    try removePrevious()
    return previous
  }
  static func set(_ server: String, value: String) throws {
    try SharedSnapshotStore.credentialLock {
      try setUnlocked(server, value: value)
      try remove(server, service: previousService)
    }
  }
  private static func setUnlocked(_ server: String, value: String) throws {
    guard !value.isEmpty, value.utf8.count <= 16384 else {
      throw NativeError.message("Invalid session value")
    }
    let q = try query(server, service: service)
    let data = Data(value.utf8)
    let status = SecItemUpdate(q as CFDictionary, [kSecValueData as String: data] as CFDictionary)
    if status == errSecItemNotFound {
      var insert = q
      insert[kSecValueData as String] = data
      insert[kSecAttrAccessible as String] = kSecAttrAccessibleAfterFirstUnlockThisDeviceOnly
      try check(SecItemAdd(insert as CFDictionary, nil))
    } else {
      try check(status)
    }
  }
  static func delete(_ server: String) throws {
    try SharedSnapshotStore.credentialLock { try deleteUnlocked(server) }
  }
  static func deleteUnlocked(_ server: String) throws {
    // If removal fails, do not expose the previous token as a fallback again.
    try remove(server, service: previousService)
    try remove(server, service: service)
  }
  private static func remove(_ server: String, service: String) throws {
    let status = SecItemDelete(try query(server, service: service) as CFDictionary)
    if status != errSecItemNotFound { try check(status) }
  }
  static func check(_ status: OSStatus) throws {
    if status != errSecSuccess {
      throw NativeError.message("Keychain operation failed (\(status))")
    }
  }
}
enum SharedSnapshotStore {
  static var group: String {
    Bundle.main.object(forInfoDictionaryKey: "PersonalOsAppGroup") as? String
      ?? "group.app.personal-os.desktop"
  }
  static var container: URL? {
    // containerURL can fabricate a path for unsandboxed callers. Check the actual signed entitlement first.
    guard let task = SecTaskCreateFromSelf(nil),
      let groups = SecTaskCopyValueForEntitlement(
        task, "com.apple.security.application-groups" as CFString, nil) as? [String],
      groups.contains(group)
    else { return nil }
    return FileManager.default.containerURL(forSecurityApplicationGroupIdentifier: group)
  }
  static var fileStore: WidgetSnapshotFileStore? { container.map(WidgetSnapshotFileStore.init) }
  static var url: URL? { fileStore?.url }
  static func credentialLock<T>(_ operation: () throws -> T) throws -> T {
    // Unsandboxed development has no shared widget container. Production keychain writers
    // join the widget lock so revoked-token cleanup cannot race a replacement sign-in.
    guard let fileStore else { return try operation() }
    return try fileStore.locked(operation)
  }
  static func write(_ snapshot: NativeSnapshot, workspaces: [String]) throws {
    guard let fileStore else {
      throw NativeError.message("Widgets require a signed App Group entitlement")
    }
    try fileStore.write(snapshot.filtered(workspaces: workspaces))
    WidgetCenter.shared.reloadAllTimelines()
  }
  static func read() -> NativeSnapshot? { fileStore?.read() }
  static func removeCompleted(_ completion: ChecklistCompletion) throws {
    guard let fileStore else { throw NativeError.message("Widgets require App Group access") }
    try fileStore.removeCompleted(completion)
    WidgetCenter.shared.reloadAllTimelines()
  }
  static func invalidateRevokedSession(server: String, account: String, rejectedToken: String)
    throws
  {
    guard let fileStore else { return }
    let cleared = try fileStore.invalidateRevokedSession(
      identity: "\(server)|\(account)", rejectedToken: rejectedToken,
      readCredential: { try SessionKeychain.getCurrent(server) },
      deleteCredential: { try SessionKeychain.deleteUnlocked(server) })
    if cleared { WidgetCenter.shared.reloadAllTimelines() }
  }
  static func clear() {
    try? fileStore?.clear()
    WidgetCenter.shared.reloadAllTimelines()
  }
}

/// The same file-locking implementation is used by the app, extension and filesystem regression tests.
struct WidgetSnapshotFileStore {
  let container: URL
  var url: URL { container.appendingPathComponent("personal-os-widget-v2.json") }
  private var lockURL: URL { container.appendingPathComponent("personal-os-widget.lock") }

  private func versionedFiles(suffix: String) throws -> [URL] {
    try FileManager.default.contentsOfDirectory(at: container, includingPropertiesForKeys: nil)
      .filter { file in
        let name = file.lastPathComponent
        guard name.hasSuffix(suffix) else { return false }
        let namespace = name.dropLast(suffix.count)
        return !namespace.isEmpty && namespace.allSatisfy {
          $0.isASCII && ($0.isLetter || $0.isNumber || $0 == "-")
        }
      }
      .sorted { $0.lastPathComponent < $1.lastPathComponent }
  }

  private func retirePreviousSnapshots() throws {
    let suffix = "-widget-v1.json"
    // Remove the old read paths first. Any older extension that could republish a cache
    // already opened its lock before reading one of those paths.
    for previous in try versionedFiles(suffix: suffix) { try removeIfPresent(previous) }

    var currentLock = stat()
    guard lstat(lockURL.path, &currentLock) == 0 else {
      throw NativeError.message("Could not identify current widget storage lock")
    }
    var held: [(descriptor: Int32, device: dev_t, inode: ino_t)] = []
    defer {
      for lock in held.reversed() {
        flock(lock.descriptor, LOCK_UN)
        Darwin.close(lock.descriptor)
      }
    }
    for lock in try versionedFiles(suffix: "-widget.lock") where lock.lastPathComponent != lockURL.lastPathComponent {
      let descriptor = Darwin.open(lock.path, O_RDWR | O_NOFOLLOW)
      guard descriptor >= 0 else { throw NativeError.message("Could not retire older widget storage") }
      var status = stat()
      guard fstat(descriptor, &status) == 0, status.st_mode & S_IFMT == S_IFREG else {
        Darwin.close(descriptor)
        throw NativeError.message("Invalid older widget storage lock")
      }
      if (status.st_dev == currentLock.st_dev && status.st_ino == currentLock.st_ino)
        || held.contains(where: { $0.device == status.st_dev && $0.inode == status.st_ino })
      {
        Darwin.close(descriptor)
        continue
      }
      guard flock(descriptor, LOCK_EX) == 0 else {
        Darwin.close(descriptor)
        throw NativeError.message("Could not retire older widget storage")
      }
      held.append((descriptor, status.st_dev, status.st_ino))
    }
    // With earlier readers drained, remove any cache they wrote back before releasing their lock.
    for previous in try versionedFiles(suffix: suffix) { try removeIfPresent(previous) }
  }

  func locked<T>(_ operation: () throws -> T) throws -> T {
    // A previous extension can still access its cache and token while the bundle is replaced.
    // The current client uses separate addresses, so the previous lock is irrelevant to it.
    let descriptor = Darwin.open(lockURL.path, O_CREAT | O_RDWR | O_NOFOLLOW, 0o600)
    guard descriptor >= 0 else { throw NativeError.message("Could not lock widget storage") }
    defer { Darwin.close(descriptor) }
    var status = stat()
    guard fstat(descriptor, &status) == 0, status.st_mode & S_IFMT == S_IFREG,
      flock(descriptor, LOCK_EX) == 0
    else { throw NativeError.message("Could not lock widget storage") }
    defer { flock(descriptor, LOCK_UN) }
    return try operation()
  }
  func write(_ snapshot: NativeSnapshot) throws {
    try locked {
      // A failed poll or settings change can republish the host's pre-completion brief.
      // Never carry the old rows themselves across a workspace or account change.
      var next = snapshot
      next.completedChecklistVersions = nil
      if let previous = readUnlocked(), previous.identity == next.identity,
        let completed = previous.completedChecklistVersions, !completed.isEmpty
      {
        var replayed = Set<String>()
        func suppress(_ item: WorkItem, kind: String) -> Bool {
          guard let version = item.completionVersion else { return false }
          let key = ChecklistCompletion.fingerprint(kind: kind, id: item.id, version: version)
          guard completed.contains(key) else { return false }
          replayed.insert(key)
          return true
        }
        next.tasks.removeAll { suppress($0, kind: "task") }
        next.reminders.removeAll { suppress($0, kind: "reminder") }
        next.completedChecklistVersions = replayed.isEmpty ? nil : replayed
      }
      try writeUnlocked(next)
    }
  }
  private func writeUnlocked(_ snapshot: NativeSnapshot) throws {
    let data = try JSONEncoder().encode(snapshot)
    guard data.count <= 256 * 1024 else {
      throw NativeError.message("Widget snapshot exceeds size limit")
    }
    try data.write(to: url, options: .atomic)
    try FileManager.default.setAttributes([.posixPermissions: 0o600], ofItemAtPath: url.path)
    try retirePreviousSnapshots()
  }
  func read() -> NativeSnapshot? { try? locked { readUnlocked() } }
  private func readUnlocked() -> NativeSnapshot? {
    // Authenticated snapshots are published by the current host after login or refresh.
    // Never let an earlier extension's cache resurrect a signed-out or replaced account.
    decodeSnapshot(at: url)
  }
  private func decodeSnapshot(at source: URL) -> NativeSnapshot? {
    guard let attributes = try? source.resourceValues(forKeys: [.fileSizeKey, .isRegularFileKey, .isSymbolicLinkKey]),
      attributes.isRegularFile == true, attributes.isSymbolicLink != true,
      let size = attributes.fileSize, size <= 256 * 1024,
      let data = try? Data(contentsOf: source),
      let snapshot = try? JSONDecoder().decode(NativeSnapshot.self, from: data), snapshot.schemaVersion == 1
    else { return nil }
    return snapshot
  }
  func removeCompleted(_ completion: ChecklistCompletion) throws {
    try locked {
      // Never remove a reopened row or a replacement account's row after a late response.
      guard var latest = readUnlocked(), completion.matches(latest) else { return }
      if completion.kind == "task" {
        latest.tasks.removeAll { $0.id == completion.id }
      } else if completion.kind == "reminder" {
        latest.reminders.removeAll { $0.id == completion.id }
      } else {
        throw NativeError.message("Invalid completed widget item")
      }
      let key = ChecklistCompletion.fingerprint(
        kind: completion.kind, id: completion.id, version: completion.version)
      latest.completedChecklistVersions = (latest.completedChecklistVersions ?? []).union([key])
      try writeUnlocked(latest)
    }
  }
  @discardableResult
  func invalidateRevokedSession(
    identity: String, rejectedToken: String,
    readCredential: () throws -> String?, deleteCredential: () throws -> Void
  ) throws -> Bool {
    try locked {
      guard readUnlocked()?.identity == identity, try readCredential() == rejectedToken else {
        return false
      }
      // Both checks and deletion occur under the same lock as host login writes.
      // Even a replacement login for the same account keeps its new credential and snapshot.
      try deleteCredential()
      try clearUnlocked()
      return true
    }
  }
  func clear() throws { try locked { try clearUnlocked() } }
  private func clearUnlocked() throws {
    try removeIfPresent(url)
    try retirePreviousSnapshots()
  }
  private func removeIfPresent(_ file: URL) throws {
    do {
      try FileManager.default.removeItem(at: file)
    } catch let error as NSError
      where error.domain == NSCocoaErrorDomain && error.code == NSFileNoSuchFileError
    {
      return
    }
  }
}
