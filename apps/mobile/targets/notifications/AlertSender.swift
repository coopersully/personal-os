import CryptoKit
import Foundation
import Security

/// Who wrote the email behind a new-mail alert. The server encrypts it for this iPhone
/// (apps/api/src/notifications/alert-sender.ts), so Apple carries it without reading it.
struct AlertSender: Decodable, Equatable {
  var name: String
  var address: String
  var icon: String?

  static func open(_ sealed: String, key: String, eventId: String) -> AlertSender? {
    guard let key = bytes(hex: key), key.count == 32, let combined = Data(base64Encoded: sealed),
      let box = try? AES.GCM.SealedBox(combined: combined),
      let text = try? AES.GCM.open(
        box, using: SymmetricKey(data: key), authenticating: Data(eventId.utf8)),
      let sender = try? JSONDecoder().decode(AlertSender.self, from: text), !sender.name.isEmpty
    else { return nil }
    return sender
  }

  static func bytes(hex: String) -> Data? {
    guard hex.count.isMultiple(of: 2) else { return nil }
    var data = Data()
    var rest = Substring(hex)
    while !rest.isEmpty {
      guard let byte = UInt8(rest.prefix(2), radix: 16) else { return nil }
      data.append(byte)
      rest = rest.dropFirst(2)
    }
    return data
  }

  /// The first letter or number of the name, as Mail shows it in the app.
  var initial: String? {
    (name.first { $0.isLetter || $0.isNumber } ?? address.first { $0.isLetter || $0.isNumber })
      .map { String($0).uppercased() }
  }

  /// The app's color for this sender (`senderColor` in src/features/mail/sender-avatar.tsx).
  func color<Color>(from colors: [Color]) -> Color {
    let hash = address.trimmingCharacters(in: .whitespacesAndNewlines).lowercased().utf16
      .reduce(UInt32(0)) { $0 &* 31 &+ UInt32($1) }
    return colors[Int(hash % UInt32(colors.count))]
  }
}

/// The key the app keeps for its alerts, readable from the first unlock after a restart, because
/// most notifications arrive while the iPhone is locked. Keep the names in step with
/// src/features/notifications/alert-key.ts.
enum AlertKey {
  /// expo-secure-store appends ":no-auth" to the service of items saved without authentication.
  static let service = "app.personal-os.alert-key:no-auth"
  static let account = "current"

  static func read() -> String? {
    guard
      let group = Bundle.main.object(forInfoDictionaryKey: "PersonalOsKeychainAccessGroup")
        as? String, !group.isEmpty, !group.contains("$(")
    else { return nil }
    let query: [String: Any] = [
      kSecClass as String: kSecClassGenericPassword,
      kSecAttrService as String: service,
      kSecAttrAccount as String: Data(account.utf8),
      kSecAttrAccessGroup as String: group,
      kSecReturnData as String: true,
      kSecMatchLimit as String: kSecMatchLimitOne,
    ]
    var item: CFTypeRef?
    guard SecItemCopyMatching(query as CFDictionary, &item) == errSecSuccess else { return nil }
    return (item as? Data).flatMap { String(data: $0, encoding: .utf8) }
  }
}
