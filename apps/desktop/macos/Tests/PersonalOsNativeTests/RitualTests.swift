import CryptoKit
import XCTest
@testable import PersonalOsNative
final class RitualTests: XCTestCase {
 func testPreviousRitualAddressMatchesOnlyTheSameIdentityDigest() throws {
  let identity = "https://api.example.com|test"
  let canonical = nativeFingerprint(identity)
  let digest = try XCTUnwrap(canonical.split(separator: ".", maxSplits: 1).last)
  let previous = "previous." + digest
  let other = nativeFingerprint("https://api.example.com|other")
  XCTAssertEqual(
   try RitualStore.previousAddress(
    matching: canonical, fileNames: [previous + ".sealed", other + ".sealed"], keyAddresses: []),
   previous)
  XCTAssertEqual(
   try RitualStore.previousAddress(
    matching: canonical, fileNames: [previous + ".unreadable-" + UUID().uuidString + ".sealed"],
    keyAddresses: [previous, canonical]),
   previous)
  XCTAssertEqual(
   try RitualStore.previousAddress(matching: canonical, fileNames: [], keyAddresses: [previous]),
   previous)
  XCTAssertNil(try RitualStore.previousAddress(
   matching: canonical, fileNames: ["wrong-prefix." + digest + ".txt", canonical + ".sealed"],
   keyAddresses: [canonical, other]))
  XCTAssertThrowsError(try RitualStore.previousAddress(
   matching: canonical, fileNames: [previous + ".sealed"], keyAddresses: ["alternate." + digest]))
 }

 func testPresentationRequiresPendingUnlockedAndDue() {
  let now = Date(timeIntervalSince1970: 1000)
  let current:[String:Any] = ["status":"pending", "dueAt":"1970-01-01T00:15:00Z", "expiresAt":"1970-01-01T00:30:00Z"]
  XCTAssertTrue(ritualShouldPresent(current, now:now, locked:false))
  XCTAssertFalse(ritualShouldPresent(current, now:now, locked:true))
  var snoozed=current; snoozed["snoozedUntil"]="1970-01-01T00:20:00Z"
  XCTAssertFalse(ritualShouldPresent(snoozed,now:now,locked:false))
  var done=current;done["status"]="completed"
  XCTAssertFalse(ritualShouldPresent(done,now:now,locked:false))
 }
}
extension RitualTests {
 func testOfflineIdentityRequiresTheSameRetainedSession() {
  let binding=ritualSessionBinding(account:"account-a",token:"session-a")
  XCTAssertEqual(ritualBoundAccount(binding,token:"session-a"),"account-a")
  XCTAssertNil(ritualBoundAccount(binding,token:"session-b"))
  XCTAssertNil(ritualBoundAccount(binding,token:nil))
 }
}

extension RitualTests {
 func testBackdropConsumesPointerInputAndStaysBelowChecklist() {
  let check = {
   _ = NSApplication.shared
   let panel = makeRitualBackdrop(frame: NSRect(x: 0, y: 0, width: 800, height: 600), kind: "morning", reduceMotion: true, reduceTransparency: false)
   XCTAssertFalse(panel.ignoresMouseEvents)
   XCTAssertLessThan(panel.level.rawValue, ritualChecklistLevel.rawValue)
   let blocker = panel.contentView?.hitTest(NSPoint(x: 20, y: 20))
   XCTAssertTrue(blocker is NSVisualEffectView)
   XCTAssertTrue(blocker?.acceptsFirstMouse(for: nil) == true)
   XCTAssertFalse(panel.canBecomeKey)
  }
  if Thread.isMainThread { check() } else { DispatchQueue.main.sync(execute: check) }
 }
}

extension RitualTests {
 func testPrivatePresentationRequiresAUsableUnlockedConsoleSession() {
  XCTAssertFalse(ritualSessionIsUnlocked(nil))
  XCTAssertFalse(ritualSessionIsUnlocked([:]))
  var session: [String: Any] = [kCGSessionOnConsoleKey as String: true, kCGSessionLoginDoneKey as String: true]
  XCTAssertTrue(ritualSessionIsUnlocked(session))
  session["CGSSessionScreenIsLocked"] = true
  XCTAssertFalse(ritualSessionIsUnlocked(session))
  session["CGSSessionScreenIsLocked"] = "unavailable"
  XCTAssertFalse(ritualSessionIsUnlocked(session))
  session["CGSSessionScreenIsLocked"] = false
  XCTAssertTrue(ritualSessionIsUnlocked(session))
  session[kCGSessionOnConsoleKey as String] = false
  XCTAssertFalse(ritualSessionIsUnlocked(session))
 }
 func testPreparationRejectsAnUnknownChecklistWindow() {
  let check = {
   _ = NSApplication.shared
   XCTAssertFalse(RitualBackdrop.shared.styleChecklist(windowAddress: UInt64.max, prepare: true))
  }
  if Thread.isMainThread { check() } else { DispatchQueue.main.sync(execute: check) }
 }
}

extension RitualTests {
 func testRapidSessionHideCannotLeaveABackdropWithoutAChecklist() {
  let check = {
   _ = NSApplication.shared
   let backdrop = RitualBackdrop.shared
   let card = NSWindow(contentRect: NSRect(x: 0, y: 0, width: 400, height: 500), styleMask: [.borderless], backing: .buffered, defer: false)
   let address = UInt64(UInt(bitPattern: Unmanaged.passUnretained(card).toOpaque()))
   _ = backdrop.styleChecklist(windowAddress: address, prepare: true)
   // Lock removes the native reference before Rust sees the notification. A
   // rapid unlock must refuse the stale ready presentation and remove blockers.
   backdrop.hide()
   XCTAssertFalse(backdrop.present(kind: "morning"))
   XCTAssertTrue(backdrop.windows.isEmpty)
   XCTAssertFalse(card.isVisible)
   XCTAssertFalse(backdrop.present(kind: "night"))
   XCTAssertTrue(backdrop.windows.isEmpty)
  }
  if Thread.isMainThread { check() } else { DispatchQueue.main.sync(execute: check) }
 }
}

extension RitualTests {
 func testUnreadableRitualCiphertextIsQuarantinedWithoutCreatingAKey() throws {
  let directory = FileManager.default.temporaryDirectory.appendingPathComponent(UUID().uuidString)
  try FileManager.default.createDirectory(at: directory, withIntermediateDirectories: true)
  defer { try? FileManager.default.removeItem(at: directory) }
  let url = directory.appendingPathComponent("identity.sealed")
  let other = directory.appendingPathComponent("other.unreadable-" + UUID().uuidString + ".sealed")
  try Data("other encrypted bytes".utf8).write(to: other)
  let bytes = Data("original encrypted bytes".utf8)
  try bytes.write(to: url)
  var lookups = 0
  let result = try RitualStore.readFile(url, identity: "identity", lookupKey: { lookups += 1; return nil })
  XCTAssertEqual(lookups, 1)
  XCTAssertEqual(result["storageWarning"] as? Bool, true)
  XCTAssertEqual((result["queue"] as? [Any])?.count, 0)
  XCTAssertFalse(FileManager.default.fileExists(atPath: url.path))
  let quarantines = try RitualStore.quarantinedFiles(url)
  XCTAssertEqual(quarantines.count, 1)
  XCTAssertEqual(try Data(contentsOf: quarantines[0]), bytes)
  XCTAssertEqual((try FileManager.default.attributesOfItem(atPath: quarantines[0].path)[.posixPermissions] as? NSNumber)?.intValue, 0o600)
  let subsequent = try RitualStore.readFile(url, identity: "identity", lookupKey: { XCTFail("Absent cache must not create/read keys"); return nil })
  XCTAssertEqual(subsequent["storageWarning"] as? Bool, true)
  try RitualStore.deleteFiles(url)
  XCTAssertTrue(try RitualStore.quarantinedFiles(url).isEmpty)
  XCTAssertTrue(FileManager.default.fileExists(atPath: other.path))
  let cleared = try RitualStore.readFile(url, identity: "identity", lookupKey: { nil })
  XCTAssertNil(cleared["storageWarning"])
 }
 func testCorruptCiphertextIsQuarantinedButLockedKeychainIsNot() throws {
  let directory = FileManager.default.temporaryDirectory.appendingPathComponent(UUID().uuidString)
  try FileManager.default.createDirectory(at: directory, withIntermediateDirectories: true)
  defer { try? FileManager.default.removeItem(at: directory) }
  let url = directory.appendingPathComponent("identity.sealed")
  let bytes = Data("corrupt ciphertext".utf8)
  try bytes.write(to: url)
  XCTAssertThrowsError(try RitualStore.readFile(url, identity: "identity", lookupKey: { throw NativeError.message("Keychain access denied") }))
  XCTAssertEqual(try Data(contentsOf: url), bytes)
  XCTAssertTrue(try RitualStore.quarantinedFiles(url).isEmpty)
  let recovered = try RitualStore.readFile(url, identity: "identity", lookupKey: { SymmetricKey(size: .bits256) })
  XCTAssertEqual(recovered["storageWarning"] as? Bool, true)
  XCTAssertEqual(try RitualStore.quarantinedFiles(url).count, 1)
 }
 func testValidEncryptedRitualCacheRemainsReadable() throws {
  let directory = FileManager.default.temporaryDirectory.appendingPathComponent(UUID().uuidString)
  try FileManager.default.createDirectory(at: directory, withIntermediateDirectories: true)
  defer { try? FileManager.default.removeItem(at: directory) }
  let url = directory.appendingPathComponent("identity.sealed")
  let key = SymmetricKey(size: .bits256)
  let plain = try JSONSerialization.data(withJSONObject: ["queue": [["answer": "private"]]])
  let sealed = try AES.GCM.seal(plain, using: key, authenticating: Data("identity".utf8))
  try XCTUnwrap(sealed.combined).write(to: url)
  let restored = try RitualStore.readFile(url, identity: "identity", lookupKey: { key })
  XCTAssertNil(restored["storageWarning"])
  XCTAssertEqual((restored["queue"] as? [[String: String]])?.first?["answer"], "private")
  XCTAssertTrue(try RitualStore.quarantinedFiles(url).isEmpty)
 }
}

extension RitualTests {
 func testRitualStorageMoveRetriesAfterKeyInstallationWithoutReencrypting() throws {
  let files = FileManager.default
  let directory = files.temporaryDirectory.appendingPathComponent(UUID().uuidString)
  try files.createDirectory(at: directory, withIntermediateDirectories: true)
  defer { try? files.removeItem(at: directory) }
  let previous = directory.appendingPathComponent("previous.sealed")
  let current = directory.appendingPathComponent("personal-os.current.sealed")
  let original = SymmetricKey(size: .bits256)
  let identity = "https://example.test|account"
  let plain = try JSONSerialization.data(withJSONObject: ["queue": [["answer": "private"]]])
  let sealed = try XCTUnwrap(AES.GCM.seal(
   plain, using: original, authenticating: Data(identity.utf8)).combined)
  try sealed.write(to: previous)

  var keys = ["previous": original]
  XCTAssertThrowsError(try RitualStore.moveAuthenticatedFile(
   from: previous, to: current, identity: identity, lookupKey: { keys[$0] },
   storeKey: { key, address in
    keys[address] = key
    throw NativeError.message("Interrupted after copying the key")
   }, retireKey: { _ in XCTFail("Key retirement must wait for the move") }))
  XCTAssertEqual(try Data(contentsOf: previous), sealed)
  XCTAssertFalse(files.fileExists(atPath: current.path))

  XCTAssertThrowsError(try RitualStore.moveAuthenticatedFile(
   from: previous, to: current, identity: identity, lookupKey: { keys[$0] },
   storeKey: { _, _ in XCTFail("Retry must reuse the already-copied key") },
   retireKey: { _ in throw NativeError.message("Interrupted after moving the ciphertext") }))
  XCTAssertFalse(files.fileExists(atPath: previous.path))
  XCTAssertEqual(try Data(contentsOf: current), sealed)
  XCTAssertNotNil(keys["previous"])
  XCTAssertTrue(try RitualStore.moveAuthenticatedFile(
   from: previous, to: current, identity: identity, lookupKey: { keys[$0] },
   storeKey: { _, _ in XCTFail("The current file and key are already in place") },
   retireKey: { keys.removeValue(forKey: $0) }))
  XCTAssertNil(keys["previous"])
  let value = try RitualStore.readFile(current, identity: identity) { keys["personal-os.current"] }
  XCTAssertEqual((value["queue"] as? [[String: String]])?.first?["answer"], "private")
 }

 func testRitualStorageMovePreservesCiphertextOnInvalidIdentityLockedKeyOrConflict() throws {
  let files = FileManager.default
  let directory = files.temporaryDirectory.appendingPathComponent(UUID().uuidString)
  try files.createDirectory(at: directory, withIntermediateDirectories: true)
  defer { try? files.removeItem(at: directory) }
  let previous = directory.appendingPathComponent("previous.sealed")
  let current = directory.appendingPathComponent("personal-os.current.sealed")
  let key = SymmetricKey(size: .bits256)
  let sealed = try XCTUnwrap(AES.GCM.seal(
   Data("{\"queue\":[\"earlier\"]}".utf8), using: key, authenticating: Data("original".utf8)).combined)
  try sealed.write(to: previous)
  let unexpectedStore: (SymmetricKey, String) throws -> Void = { _, _ in
   XCTFail("A failed migration cannot install a key")
  }
  let unexpectedRetirement: (String) throws -> Void = { _ in XCTFail("The original key must be preserved") }
  XCTAssertFalse(try RitualStore.moveAuthenticatedFile(
   from: previous, to: current, identity: "another-account", lookupKey: { _ in key },
   storeKey: unexpectedStore, retireKey: unexpectedRetirement))
  XCTAssertThrowsError(try RitualStore.moveAuthenticatedFile(
   from: previous, to: current, identity: "original",
   lookupKey: { _ in throw NativeError.message("Locked Keychain") }, storeKey: unexpectedStore, retireKey: unexpectedRetirement))
  XCTAssertThrowsError(try RitualStore.moveAuthenticatedFile(
   from: previous, to: current, identity: "original",
   lookupKey: { $0 == "previous" ? key : SymmetricKey(size: .bits256) },
   storeKey: unexpectedStore, retireKey: unexpectedRetirement))
  XCTAssertThrowsError(try RitualStore.moveAuthenticatedFile(
   from: previous, to: current, identity: "original", lookupKey: { $0 == "previous" ? key : nil },
   storeKey: { _, _ in }, retireKey: unexpectedRetirement))
  XCTAssertEqual(try Data(contentsOf: previous), sealed)
  XCTAssertFalse(files.fileExists(atPath: current.path))

  let currentKey = SymmetricKey(size: .bits256)
  let independent = try XCTUnwrap(AES.GCM.seal(
   Data("{\"queue\":[\"current\"]}".utf8), using: currentKey,
   authenticating: Data("original".utf8)).combined)
  try independent.write(to: current)
  let recovery = try RitualStore.readConflict(
   previous: previous, current: current, identity: "original",
   lookupKey: { $0 == "previous" ? key : currentKey })
  XCTAssertEqual(recovery["storageConflict"] as? Bool, true)
  XCTAssertEqual(recovery["queue"] as? [String], ["current"])
  XCTAssertEqual((recovery["alternateStorage"] as? [String: Any])?["queue"] as? [String], ["earlier"])
  XCTAssertThrowsError(try RitualStore.moveAuthenticatedFile(
   from: previous, to: current, identity: "original", lookupKey: { _ in key },
   storeKey: unexpectedStore, retireKey: unexpectedRetirement))
  XCTAssertEqual(try Data(contentsOf: previous), sealed)
  XCTAssertEqual(try Data(contentsOf: current), independent)
 }

 func testRitualClearRemovesBothFilesBeforeAttemptingBothKeyDeletions() throws {
  let files = FileManager.default
  let directory = files.temporaryDirectory.appendingPathComponent(UUID().uuidString)
  try files.createDirectory(at: directory, withIntermediateDirectories: true)
  defer { try? files.removeItem(at: directory) }
  let previous = directory.appendingPathComponent("previous.sealed")
  let current = directory.appendingPathComponent("personal-os.current.sealed")
  try Data("earlier".utf8).write(to: previous)
  try Data("current".utf8).write(to: current)
  let oldKey = SymmetricKey(size: .bits256)
  var keys = ["previous": oldKey, "personal-os.current": oldKey]
  var attempts: [String] = []
  XCTAssertThrowsError(try RitualStore.clear(previous: previous, current: current) { address in
   XCTAssertFalse(files.fileExists(atPath: previous.path))
   XCTAssertFalse(files.fileExists(atPath: current.path))
   attempts.append(address)
   if address == "previous" { throw NativeError.message("Locked Keychain") }
   keys.removeValue(forKey: address)
  })
  XCTAssertEqual(attempts, ["previous", "personal-os.current"])
  XCTAssertNotNil(keys["previous"])
  let replacementKey = SymmetricKey(size: .bits256)
  keys["personal-os.current"] = replacementKey
  let fresh = try XCTUnwrap(AES.GCM.seal(
   Data("{}".utf8), using: replacementKey, authenticating: Data("account".utf8)).combined)
  try fresh.write(to: current)
  XCTAssertTrue(try RitualStore.moveAuthenticatedFile(
   from: previous, to: current, identity: "account", lookupKey: { keys[$0] },
   storeKey: { _, _ in XCTFail("Discard recovery must not recreate a key") },
   retireKey: { keys.removeValue(forKey: $0) }))
  XCTAssertNil(keys["previous"])
  XCTAssertEqual(try Data(contentsOf: current), fresh)
 }


 func testRitualConflictSurvivesRepeatedReadsAfterCurrentRecordIsQuarantined() throws {
  let files = FileManager.default
  let directory = files.temporaryDirectory.appendingPathComponent(UUID().uuidString)
  try files.createDirectory(at: directory, withIntermediateDirectories: true)
  defer { try? files.removeItem(at: directory) }
  let previous = directory.appendingPathComponent("previous.sealed")
  let current = directory.appendingPathComponent("personal-os.current.sealed")
  let previousKey = SymmetricKey(size: .bits256)
  let currentKey = SymmetricKey(size: .bits256)
  let sealed = try XCTUnwrap(AES.GCM.seal(
   Data("{\"queue\":[\"earlier\"]}".utf8), using: previousKey,
   authenticating: Data("original".utf8)).combined)
  let corrupt = Data("unreadable current ciphertext".utf8)
  try sealed.write(to: previous)
  try corrupt.write(to: current)
  for _ in 0..<2 {
   let value = try RitualStore.readLocations(
    previous: previous, current: current, identity: "original",
    lookupKey: { $0 == "previous" ? previousKey : currentKey },
    storeKey: { _, _ in XCTFail("Conflict must not install a key") },
    retireKey: { _ in XCTFail("Conflict must not retire a key") })
   XCTAssertEqual(value["storageConflict"] as? Bool, true)
   XCTAssertEqual(value["storageWarning"] as? Bool, true)
   XCTAssertEqual((value["alternateStorage"] as? [String: Any])?["queue"] as? [String], ["earlier"])
  }
  XCTAssertEqual(try Data(contentsOf: previous), sealed)
  XCTAssertEqual(try Data(contentsOf: XCTUnwrap(RitualStore.quarantinedFiles(current).first)), corrupt)
 }

}
