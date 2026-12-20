import Foundation

// Standalone regression executable. Compile this file with _shared/CalendarToday.swift.
// Isolate the decoder, cache and Siri answers from iOS session and Keychain facilities.
enum MailWidgetSession {
  enum Access {
    case signedIn(Credentials)
    case signedOut, locked, unavailable
  }
  struct Credentials {
    let origin: String
    let token: String
  }
  static let appGroup: String? = nil
  static let identity: String? = nil
  static func read() -> Access { fatalError("No session access expected") }
}

enum NativeError: Error { case message(String) }

func parseDate(_ text: String) -> Date? { ISO8601DateFormatter().date(from: text) }

@main
enum CalendarTodayTests {
  static let now = parseDate("2026-12-09T15:00:00Z")!

  static func answer(_ coverage: String, withBlock: Bool = true) throws -> CalendarNow {
    let block = #"{"startsAt":"2026-12-09T15:00:00Z","endsAt":"2026-12-09T16:00:00Z","minutes":60}"#
    let data = """
      {"today":{"generatedAt":"2026-12-09T15:00:00Z","timeZone":"UTC","date":"2026-12-09",
       "happeningNow":[],"later":[],"nothingLeft":true,
       "freeTime":{"blocks":[\(withBlock ? block : "")]\(coverage)},
       "checks":{"meals":[{"meal":"lunch","window":{"endsAt":"2026-12-09T16:00:00Z"},"hasRoom":false}]}}}
      """
    return try CalendarNow.decode(Data(data.utf8))
  }

  static func unconfirmed(_ today: CalendarNow) {
    precondition(!today.hasCompleteAvailability)
    precondition(today.at(now).free.isEmpty && today.at(now).flag == nil)
    precondition(today.noNextLabel == "availability unconfirmed")
    precondition(CalendarSpoken.whenFree(today, now: now) == "Free time is unconfirmed.")
    precondition(CalendarSpoken.whatsNext(today, now: now).contains("unconfirmed"))
  }

  static func main() throws {
    let complete = #","coverage":{"complete":true,"reasons":[]}"#
    let stale = #","coverage":{"complete":false,"reasons":["stale"]}"#
    unconfirmed(try answer(""))
    unconfirmed(try answer(stale))
    let full = try answer(complete, withBlock: false)
    precondition(
      CalendarSpoken.whenFree(full, now: now) == "No free blocks left in today’s work hours.")
    precondition(
      CalendarSpoken.whatsNext(full, now: now) == "No upcoming commitments on shown calendars.")
    let fresh = try answer(complete)
    precondition(fresh.at(now).free.first?.minutes == 60)
    precondition(CalendarSpoken.whenFree(fresh, now: now).contains("1 h"))

    let folder = FileManager.default.temporaryDirectory.appendingPathComponent(UUID().uuidString)
    try FileManager.default.createDirectory(at: folder, withIntermediateDirectories: false)
    defer { try? FileManager.default.removeItem(at: folder) }
    let cache = CalendarTodayCache(container: folder)
    for value in [fresh, try answer(stale), try answer("")] {
      try cache.write(value, identity: "owner")
      guard let cached = cache.read(identity: "owner") else { fatalError("Cache miss") }
      precondition(cached == value && cache.read(identity: "other") == nil)
      let fallback = CalendarTodayLoader.Result(today: cached, stale: true)
      unconfirmed(fallback.today)
      unconfirmed(fallback.forDisplay)
    }
  }
}
