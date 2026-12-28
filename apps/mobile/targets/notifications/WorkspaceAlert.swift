import Intents
import UserNotifications

// Built into the notification extension and, through a link, the app's workspace-alerts module.

/// The workspaces a notification can come from. Each has a picture named `workspace-<name>.png`.
enum AlertWorkspace: String {
  case today, mail, tasks, calendar, finances, notes

  var name: String { rawValue.prefix(1).uppercased() + rawValue.dropFirst() }
  /// Loose resource, so its name is the file's name in whichever bundle holds it.
  var picture: INImage? {
    Bundle.main.url(forResource: "workspace-\(rawValue)", withExtension: "png")
      .flatMap { try? Data(contentsOf: $0) }
      .map(INImage.init(imageData:))
  }
}

/// Who a notification is from: a workspace, or the person who wrote.
struct AlertVoice {
  var id: String
  var name: String
  var emailAddress: String?
  var picture: INImage?

  static func workspace(_ workspace: AlertWorkspace) -> AlertVoice {
    AlertVoice(
      id: "personal-os.\(workspace.rawValue)", name: workspace.name, picture: workspace.picture)
  }
}

/// iOS shows a picture other than the app's own icon only on a communication notification, so the
/// workspace or person stands as the sender of an incoming message. iOS keeps a small nohmi icon in
/// the corner. https://developer.apple.com/documentation/usernotifications/implementing-communication-notifications
///
/// Apple's guide also donates each message to Siri. nohmi doesn't, because iOS would keep a history
/// of who wrote and suggest workspaces as people.
enum AlertDressing {
  static func dress(_ content: UNNotificationContent, from voice: AlertVoice) throws
    -> UNNotificationContent
  {
    let sender = INPerson(
      // An address lets iOS match a contact; a workspace is nobody in Contacts.
      personHandle: INPersonHandle(
        value: voice.emailAddress ?? voice.id, type: voice.emailAddress == nil ? .unknown : .emailAddress),
      nameComponents: nil, displayName: voice.name, image: voice.picture, contactIdentifier: nil,
      customIdentifier: voice.id, isMe: false, suggestionType: .none)
    let intent = INSendMessageIntent(
      recipients: nil, outgoingMessageType: .outgoingMessageText, content: content.body,
      speakableGroupName: nil, conversationIdentifier: voice.id, serviceName: nil, sender: sender,
      attachments: nil)
    return try content.updating(from: intent)
  }
}
