import Darwin
import Foundation
import Security
import WidgetKit

enum SessionKeychain {
  static let service = "app.personal-os.desktop.session"
  static var accessGroup: String? {
    Bundle.main.object(forInfoDictionaryKey: "PersonalOsKeychainAccessGroup") as? String
  }
  static func query(_ server: String) throws -> [String: Any] {
    var q: [String: Any] = [
      kSecClass as String: kSecClassGenericPassword, kSecAttrService as String: service,
      kSecAttrAccount as String: try canonicalOrigin(server),
    ]
    if let group = accessGroup, !group.isEmpty, !group.contains("$(") {
      q[kSecAttrAccessGroup as String] = group
    }
    return q
  }
  static func get(_ server: String) throws -> String? {
    var q = try query(server)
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
  static func set(_ server: String, value: String) throws {
    try SharedSnapshotStore.credentialLock { try setUnlocked(server, value: value) }
  }
  private static func setUnlocked(_ server: String, value: String) throws {
    guard !value.isEmpty, value.utf8.count <= 16384 else {
      throw NativeError.message("Invalid session value")
    }
    let q = try query(server)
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
    let status = SecItemDelete(try query(server) as CFDictionary)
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
  static func removeCompleted(id: String, kind: String, identity: String) throws {
    guard let fileStore else { throw NativeError.message("Widgets require App Group access") }
    try fileStore.removeCompleted(id: id, kind: kind, identity: identity)
    WidgetCenter.shared.reloadAllTimelines()
  }
  static func invalidateRevokedSession(server: String, account: String, rejectedToken: String)
    throws
  {
    guard let fileStore else { return }
    let cleared = try fileStore.invalidateRevokedSession(
      identity: "\(server)|\(account)", rejectedToken: rejectedToken,
      readCredential: { try SessionKeychain.get(server) },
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
  var url: URL { container.appendingPathComponent("personal-os-widget-v1.json") }
  private var lockURL: URL { container.appendingPathComponent("personal-os-widget.lock") }

  private func previousFiles(suffix: String, excluding current: URL) throws -> [URL] {
    try FileManager.default.contentsOfDirectory(at: container, includingPropertiesForKeys: nil)
      .filter { file in
        let name = file.lastPathComponent
        guard name != current.lastPathComponent, name.hasSuffix(suffix) else { return false }
        let namespace = name.dropLast(suffix.count)
        return !namespace.isEmpty && namespace.allSatisfy { $0.isASCII && ($0.isLetter || $0.isNumber) }
      }
      .sorted { $0.lastPathComponent < $1.lastPathComponent }
  }

  func locked<T>(_ operation: () throws -> T) throws -> T {
    var locks: [(descriptor: Int32, device: dev_t, inode: ino_t)] = []
    defer {
      for lock in locks.reversed() {
        flock(lock.descriptor, LOCK_UN)
        Darwin.close(lock.descriptor)
      }
    }
    func acquire(_ url: URL, create: Bool) throws {
      let descriptor = Darwin.open(url.path, O_RDWR | O_NOFOLLOW | (create ? O_CREAT : 0), 0o600)
      guard descriptor >= 0 else { throw NativeError.message("Could not lock widget storage") }
      var status = stat()
      guard fstat(descriptor, &status) == 0, status.st_mode & S_IFMT == S_IFREG else {
        Darwin.close(descriptor)
        throw NativeError.message("Invalid widget storage lock")
      }
      if locks.contains(where: { $0.device == status.st_dev && $0.inode == status.st_ino }) {
        Darwin.close(descriptor)
        return
      }
      guard flock(descriptor, LOCK_EX) == 0 else {
        Darwin.close(descriptor)
        throw NativeError.message("Could not lock widget storage")
      }
      locks.append((descriptor, status.st_dev, status.st_ino))
    }
    try acquire(lockURL, create: true)
    // An extension still running during replacement holds its existing app-group lock.
    for previous in try previousFiles(suffix: "-widget.lock", excluding: lockURL) {
      try acquire(previous, create: false)
    }
    return try operation()
  }
  func write(_ snapshot: NativeSnapshot) throws { try locked { try writeUnlocked(snapshot) } }
  private func writeUnlocked(_ snapshot: NativeSnapshot) throws {
    let data = try JSONEncoder().encode(snapshot)
    guard data.count <= 256 * 1024 else {
      throw NativeError.message("Widget snapshot exceeds size limit")
    }
    try data.write(to: url, options: .atomic)
    try FileManager.default.setAttributes([.posixPermissions: 0o600], ofItemAtPath: url.path)
    for previous in try previousFiles(suffix: "-widget-v1.json", excluding: url) {
      try removeIfPresent(previous)
    }
  }
  func read() -> NativeSnapshot? { try? locked { try readUnlocked() } }
  private func readUnlocked() throws -> NativeSnapshot? {
    let files = FileManager.default
    if files.fileExists(atPath: url.path) { return decodeSnapshot(at: url) }
    let previous = try previousFiles(suffix: "-widget-v1.json", excluding: url)
    guard previous.count == 1, let source = previous.first, let snapshot = decodeSnapshot(at: source)
    else { return nil }
    try files.moveItem(at: source, to: url)
    return snapshot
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
  func removeCompleted(id: String, kind: String, identity: String) throws {
    try locked {
      guard var latest = try readUnlocked(), latest.identity == identity else { return }
      if kind == "task" {
        latest.tasks.removeAll { $0.id == id }
      } else if kind == "reminder" {
        latest.reminders.removeAll { $0.id == id }
      } else {
        throw NativeError.message("Invalid completed widget item")
      }
      try writeUnlocked(latest)
    }
  }
  @discardableResult
  func invalidateRevokedSession(
    identity: String, rejectedToken: String,
    readCredential: () throws -> String?, deleteCredential: () throws -> Void
  ) throws -> Bool {
    try locked {
      guard try readUnlocked()?.identity == identity, try readCredential() == rejectedToken else {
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
    for previous in try previousFiles(suffix: "-widget-v1.json", excluding: url) {
      try removeIfPresent(previous)
    }
    try removeIfPresent(url)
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
