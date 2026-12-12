import CryptoKit
import Foundation
import Security

func ritualSessionBinding(account: String, token: String) -> [String: Any] {
  ["accountId": account, "credentialDigest": SHA256.hash(data: Data(token.utf8)).map { String(format: "%02x", $0) }.joined()]
}

func ritualBoundAccount(_ binding: [String: Any], token: String?) -> String? {
  guard let token, !token.isEmpty,
    let account = binding["accountId"] as? String, !account.isEmpty,
    let digest = binding["credentialDigest"] as? String,
    digest == ritualSessionBinding(account: account, token: token)["credentialDigest"] as? String
  else { return nil }
  return account
}

/// Private responses never enter the plain desktop preference or widget stores.
enum RitualStore {
 private static func keyQuery(_ address: String) -> [String: Any] {
  [
   kSecClass as String: kSecClassGenericPassword,
   kSecAttrService as String: "app.personal-os.ritual-key",
   kSecAttrAccount as String: address,
  ]
 }

 private static func existingKey(_ address: String) throws -> SymmetricKey? {
  var lookup = keyQuery(address)
  lookup[kSecReturnData as String] = true
  lookup[kSecMatchLimit as String] = kSecMatchLimitOne
  var result: CFTypeRef?
  let status = SecItemCopyMatching(lookup as CFDictionary, &result)
  if status == errSecItemNotFound { return nil }
  try SessionKeychain.check(status)
  guard let bytes = result as? Data, bytes.count == 32 else {
   throw NativeError.message("Invalid ritual storage key")
  }
  return SymmetricKey(data: bytes)
 }

 private static func insertKey(_ key: SymmetricKey, at address: String) throws {
  var item = keyQuery(address)
  item[kSecValueData as String] = key.withUnsafeBytes { Data($0) }
  item[kSecAttrAccessible as String] = kSecAttrAccessibleWhenUnlockedThisDeviceOnly
  let status = SecItemAdd(item as CFDictionary, nil)
  // A retry may find the same key already installed after an interrupted file move.
  if status == errSecDuplicateItem, try existingKey(address) == key { return }
  try SessionKeychain.check(status)
 }

 private static func directory() throws -> URL {
  let base = try FileManager.default.url(
   for: .applicationSupportDirectory, in: .userDomainMask, appropriateFor: nil, create: true
  ).appendingPathComponent("app.personal-os.desktop/rituals", isDirectory: true)
  try FileManager.default.createDirectory(
   at: base, withIntermediateDirectories: true, attributes: [.posixPermissions: 0o700])
  return base
 }

 private static func address(_ url: URL) -> String {
  url.deletingPathExtension().lastPathComponent
 }

 /// Installs the same key under the current address before moving authenticated ciphertext.
 /// The move leaves one authoritative file and a retry can reuse an already-installed key.
 /// An unreadable source stays where the caller's existing recovery flow can quarantine it.
 static func moveAuthenticatedFile(
  from previous: URL, to current: URL, identity: String,
  lookupKey: (String) throws -> SymmetricKey?,
  storeKey: (SymmetricKey, String) throws -> Void, retireKey: (String) throws -> Void
 ) throws -> Bool {
  let files = FileManager.default
  guard files.fileExists(atPath: previous.path) else {
   // A move or explicit discard may have finished before the old Keychain item was removed.
   guard try quarantinedFiles(previous).isEmpty, try lookupKey(address(previous)) != nil else {
    return true
   }
   if files.fileExists(atPath: current.path) {
    let sealed = try Data(contentsOf: current)
    if let currentKey = try lookupKey(address(current)),
     (try? decode(sealed, key: currentKey, identity: identity)) != nil
    {
     try retireKey(address(previous))
    }
   } else if try quarantinedFiles(current).isEmpty {
    try retireKey(address(previous))
   }
   return true
  }
  guard !files.fileExists(atPath: current.path), try quarantinedFiles(current).isEmpty else {
   throw NativeError.message("Two saved ritual records need recovery")
  }
  let attributes = try previous.resourceValues(forKeys: [.isRegularFileKey, .isSymbolicLinkKey])
  guard attributes.isRegularFile == true, attributes.isSymbolicLink != true else {
   throw NativeError.message("Invalid ritual storage file")
  }
  let sealed = try Data(contentsOf: previous)
  // A locked Keychain error must propagate without quarantining or moving the original.
  guard let key = try lookupKey(address(previous)),
   (try? decode(sealed, key: key, identity: identity)) != nil
  else { return false }
  if let currentKey = try lookupKey(address(current)) {
   guard currentKey == key else {
    throw NativeError.message("Conflicting ritual storage keys need recovery")
   }
  } else {
   try storeKey(key, address(current))
   guard try lookupKey(address(current)) == key else {
    throw NativeError.message("Unable to verify the copied ritual storage key")
   }
  }
  try files.moveItem(at: previous, to: current)
  if try quarantinedFiles(previous).isEmpty { try retireKey(address(previous)) }
  return true
 }

 private static func keyAddresses() throws -> [String] {
  let query: [String: Any] = [
   kSecClass as String: kSecClassGenericPassword,
   kSecAttrService as String: "app.personal-os.ritual-key",
   kSecReturnAttributes as String: true,
   kSecMatchLimit as String: kSecMatchLimitAll,
  ]
  var result: CFTypeRef?
  let status = SecItemCopyMatching(query as CFDictionary, &result)
  if status == errSecItemNotFound { return [] }
  try SessionKeychain.check(status)
  guard let items = result as? [[String: Any]] else { throw NativeError.message("Invalid ritual storage keys") }
  return items.compactMap { $0[kSecAttrAccount as String] as? String }
 }

 static func previousAddress(
  matching current: String, fileNames: [String], keyAddresses: [String]
 ) throws -> String? {
  guard let digest = current.split(separator: ".", maxSplits: 1).last else { return nil }
  let fileAddresses = fileNames.compactMap { name -> String? in
   guard name.hasSuffix(".sealed") else { return nil }
   let stem = String(name.dropLast(".sealed".count))
   guard let recovery = stem.range(of: ".unreadable-") else { return stem }
   guard UUID(uuidString: String(stem[recovery.upperBound...])) != nil else { return nil }
   return String(stem[..<recovery.lowerBound])
  }
  let candidates = Set((fileAddresses + keyAddresses).filter { address in
   let parts = address.split(separator: ".", maxSplits: 1)
   return address != current && parts.count == 2 && parts[1] == digest
    && parts[0].allSatisfy { $0.isASCII && ($0.isLetter || $0.isNumber || $0 == "-") }
  })
  guard candidates.count <= 1 else { throw NativeError.message("Multiple saved ritual records need recovery") }
  return candidates.first
 }

 private static func locations(_ identity: String) throws -> (previous: URL?, current: URL) {
  let base = try directory()
  let current = nativeFingerprint(identity)
  let names = try FileManager.default.contentsOfDirectory(atPath: base.path)
  let previous = try previousAddress(matching: current, fileNames: names, keyAddresses: keyAddresses())
  return (
   previous.map { base.appendingPathComponent($0 + ".sealed") },
   base.appendingPathComponent(current + ".sealed")
  )
 }

 private static func decode(_ sealed: Data, key: SymmetricKey, identity: String) throws -> [String: Any] {
  let plain = try AES.GCM.open(
   AES.GCM.SealedBox(combined: sealed), using: key, authenticating: Data(identity.utf8))
  guard let value = try JSONSerialization.jsonObject(with: plain) as? [String: Any] else {
   throw NativeError.message("Invalid ritual storage")
  }
  return value
 }
 static func quarantinedFiles(_ url: URL) throws -> [URL] {
  let prefix = url.deletingPathExtension().lastPathComponent + ".unreadable-"
  return try FileManager.default.contentsOfDirectory(at: url.deletingLastPathComponent(), includingPropertiesForKeys: nil).filter { candidate in
   let name = candidate.lastPathComponent
   guard name.hasPrefix(prefix), name.hasSuffix(".sealed") else { return false }
   return UUID(uuidString: String(name.dropFirst(prefix.count).dropLast(".sealed".count))) != nil
  }
 }
 static func readFile(_ url: URL, identity: String, lookupKey: () throws -> SymmetricKey?) throws -> [String: Any] {
  var value: [String: Any] = ["enabled": false, "queue": [], "state": NSNull()]
  if FileManager.default.fileExists(atPath: url.path) {
   let sealed = try Data(contentsOf: url)
   // Locked/denied Keychain access is transient: let it throw before any move.
   let existingKey = try lookupKey()
   do {
    guard let existingKey else { throw NativeError.message("Missing ritual key") }
    value = try decode(sealed, key: existingKey, identity: identity)
   } catch {
    let quarantine = url.deletingLastPathComponent().appendingPathComponent(url.deletingPathExtension().lastPathComponent + ".unreadable-" + UUID().uuidString + ".sealed")
    try FileManager.default.setAttributes([.posixPermissions: 0o600], ofItemAtPath: url.path)
    try FileManager.default.moveItem(at: url, to: quarantine)
   }
  }
  if try !quarantinedFiles(url).isEmpty { value["storageWarning"] = true }
  else { value.removeValue(forKey: "storageWarning") }
  return value
 }
 static func read(_ identity: String) throws -> [String: Any] {
  let (previous, current) = try locations(identity)
  guard let previous else {
   return try readFile(current, identity: identity, lookupKey: { try existingKey(address(current)) })
  }
  return try readLocations(
   previous: previous, current: current, identity: identity, lookupKey: existingKey,
   storeKey: insertKey, retireKey: deleteKey)
 }

 static func readLocations(
  previous: URL, current: URL, identity: String, lookupKey: (String) throws -> SymmetricKey?,
  storeKey: (SymmetricKey, String) throws -> Void, retireKey: (String) throws -> Void
 ) throws -> [String: Any] {
  let files = FileManager.default
  if files.fileExists(atPath: previous.path) {
   let currentNeedsRecovery = try !quarantinedFiles(current).isEmpty
   if currentNeedsRecovery || files.fileExists(atPath: current.path) {
    return try readConflict(previous: previous, current: current, identity: identity, lookupKey: lookupKey)
   }
  }
  let moved = try moveAuthenticatedFile(
   from: previous, to: current, identity: identity, lookupKey: lookupKey, storeKey: storeKey,
   retireKey: retireKey)
  let url = moved ? current : previous
  var value = try readFile(url, identity: identity, lookupKey: { try lookupKey(address(url)) })
  if moved, try !quarantinedFiles(previous).isEmpty { value["storageWarning"] = true }
  return value
 }

 static func readConflict(
  previous: URL, current: URL, identity: String, lookupKey: (String) throws -> SymmetricKey?
 ) throws -> [String: Any] {
  var value = try readFile(current, identity: identity, lookupKey: { try lookupKey(address(current)) })
  let alternate = try readFile(previous, identity: identity, lookupKey: { try lookupKey(address(previous)) })
  value["storageConflict"] = true
  value["alternateStorage"] = alternate
  return value
 }

 private static func deleteKey(_ address: String) throws {
  let status = SecItemDelete(keyQuery(address) as CFDictionary)
  if status != errSecItemNotFound { try SessionKeychain.check(status) }
 }

 static func deleteFiles(_ url: URL) throws {
  if FileManager.default.fileExists(atPath:url.path) {try FileManager.default.removeItem(at:url)}
  for quarantine in try quarantinedFiles(url) { try FileManager.default.removeItem(at: quarantine) }
 }
 static func clear(previous: URL, current: URL, removeKey: (String) throws -> Void) throws {
  // Remove all ciphertext before Keychain can reject access to either alias.
  var firstFailure: Error?
  for url in [previous, current] {
   do { try deleteFiles(url) }
   catch { if firstFailure == nil { firstFailure = error } }
  }
  // Keep the keys when removing any ciphertext failed so recovery can retry.
  if let firstFailure { throw firstFailure }
  for url in [previous, current] {
   do { try removeKey(address(url)) }
   catch { if firstFailure == nil { firstFailure = error } }
  }
  if let firstFailure { throw firstFailure }
 }

 static func delete(_ identity: String) throws {
  let (previous, current) = try locations(identity)
  if let previous {
   try clear(previous: previous, current: current, removeKey: deleteKey)
  } else {
   try deleteFiles(current)
   try deleteKey(address(current))
  }
 }

 static func write(_ identity: String, _ value: [String: Any]) throws {
  let plain = try JSONSerialization.data(withJSONObject: value)
  guard plain.count <= 768 * 1024 else {
   throw NativeError.message("Sync pending ritual changes before adding more.")
  }
  let (previous, current) = try locations(identity)
  if let previous, try !moveAuthenticatedFile(
   from: previous, to: current, identity: identity, lookupKey: existingKey, storeKey: insertKey,
   retireKey: deleteKey)
  { throw NativeError.message("Recover saved ritual data before replacing it") }
  let key: SymmetricKey
  if let existing = try existingKey(address(current)) {
   key = existing
  } else {
   guard !FileManager.default.fileExists(atPath: current.path) else {
    throw NativeError.message("Recover saved ritual data before replacing it")
   }
   key = SymmetricKey(size: .bits256)
   try insertKey(key, at: address(current))
  }
  let sealed = try AES.GCM.seal(plain, using: key, authenticating: Data(identity.utf8))
  guard let combined = sealed.combined else { throw NativeError.message("Cannot protect ritual data") }
  try combined.write(to: current, options: .atomic)
  try FileManager.default.setAttributes([.posixPermissions: 0o600], ofItemAtPath: current.path)
 }
}
