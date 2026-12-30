import CryptoKit
import EventKit
import ExpoModulesCore
import Foundation

/// Reaches JavaScript as `ERR_REMINDER_ACCESS_DENIED`.
final class ReminderAccessDeniedException: Exception, @unchecked Sendable {
  override var reason: String { "nohmi may not read Reminders." }
}
final class RemindersUnavailableException: Exception, @unchecked Sendable {
  override var reason: String { "iOS did not answer with the reminders." }
}

// No EventKit writes. Only the open instance is copied, including for repeating items.
final class ReminderReader {
  private let store = EKEventStore()

  func read() async throws -> [[String: String]] {
    let granted: Bool
    if #available(iOS 17.0, *) {
      granted = try await store.requestFullAccessToReminders()
    } else {
      granted = try await store.requestAccess(to: .reminder)
    }
    guard granted else { throw ReminderAccessDeniedException() }
    let predicate = store.predicateForIncompleteReminders(
      withDueDateStarting: nil, ending: nil, calendars: nil)
    let items: [EKReminder] = try await withCheckedThrowingContinuation { continuation in
      store.fetchReminders(matching: predicate) { reminders in
        guard let reminders else {
          continuation.resume(throwing: RemindersUnavailableException())
          return
        }
        continuation.resume(returning: reminders)
      }
    }
    let formatter = ISO8601DateFormatter()
    return items.map { item in
      var row = [
        "key": Self.key(item.calendarItemIdentifier),
        "title": item.title ?? "",
      ]
      row["notes"] = item.notes
      if var components = item.dueDateComponents {
        // Date-only reminders remain due through the local day.
        if components.hour == nil {
          components.hour = 23
          components.minute = 59
        }
        var calendar = components.calendar ?? Calendar.current
        calendar.timeZone = components.timeZone ?? TimeZone.current
        if let date = calendar.date(from: components) {
          row["dueAt"] = formatter.string(from: date)
          row["timezone"] = calendar.timeZone.identifier
        }
      }
      return row
    }
  }

  // Keep the EventKit identifier on the device. The API scopes replay keys to the owner.
  private static func key(_ identifier: String) -> String {
    var bytes = Array(SHA256.hash(data: Data(("nohmi-reminder:" + identifier).utf8)).prefix(16))
    bytes[6] = (bytes[6] & 0x0f) | 0x80
    bytes[8] = (bytes[8] & 0x3f) | 0x80
    return bytes.withUnsafeBytes { UUID(uuid: $0.loadUnaligned(as: uuid_t.self)).uuidString }
  }
}
