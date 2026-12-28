import UserNotifications

/// Adds the workspace's icon, or the picture of whoever wrote, to a push before iOS shows it.
/// Whatever goes wrong, the notification still appears as the server sent it.
final class NotificationService: UNNotificationServiceExtension {
  private let lock = NSLock()
  private var deliver: ((UNNotificationContent) -> Void)?
  private var original: UNNotificationContent?
  private var work: Task<Void, Never>?

  override func didReceive(
    _ request: UNNotificationRequest,
    withContentHandler contentHandler: @escaping (UNNotificationContent) -> Void
  ) {
    let content = request.content
    lock.withLock {
      deliver = contentHandler
      original = content
    }
    work = Task { [weak self] in
      let dressed = await Self.dressed(content)
      self?.finish(with: dressed)
    }
  }

  override func serviceExtensionTimeWillExpire() {
    work?.cancel()
    if let original = lock.withLock({ original }) { finish(with: original) }
  }

  /// iOS ignores the picture if the handler is called twice.
  private func finish(with content: UNNotificationContent) {
    let handler = lock.withLock {
      defer { deliver = nil }
      return deliver
    }
    handler?(content)
  }

  private static func dressed(_ content: UNNotificationContent) async -> UNNotificationContent {
    guard
      let workspace = (content.userInfo["workspace"] as? String).flatMap(
        AlertWorkspace.init(rawValue:))
    else { return content }
    if let sealed = content.userInfo["sender"] as? String,
      let eventId = content.userInfo["eventId"] as? String, let key = AlertKey.read(),
      let sender = AlertSender.open(sealed, key: key, eventId: eventId),
      let named = content.mutableCopy() as? UNMutableNotificationContent
    {
      // iOS puts the sender's name in the title, so the workspace moves to the second line.
      named.title = sender.name
      named.subtitle = workspace.name
      named.body = "Sent you an email."
      let voice = AlertVoice(
        id: "personal-os.mail.\(sender.address.lowercased())", name: sender.name,
        emailAddress: sender.address, picture: await SenderPicture.image(for: sender))
      return (try? await AlertDressing.dress(named, from: voice)) ?? named
    }
    return (try? await AlertDressing.dress(content, from: .workspace(workspace))) ?? content
  }
}
