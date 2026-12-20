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
    precondition(!today.at(now).hasCompleteAvailability)
    precondition(today.at(now).free.isEmpty && today.at(now).flag == nil)
    precondition(today.at(now).noNextLabel == "availability unconfirmed")
    precondition(CalendarSpoken.whenFree(today, now: now) == "Free time is unconfirmed.")
    precondition(CalendarSpoken.whatsNext(today, now: now).contains("unconfirmed"))
  }

  static func delayedRefresh(_ fresh: CalendarNow) {
    let expiry = now.addingTimeInterval(900)
    precondition(fresh.at(expiry.addingTimeInterval(-1)).flag == .noMealRoom("lunch"))
    precondition(fresh.widgetDates(from: now.addingTimeInterval(300)).contains(expiry))
    let expired = fresh.at(expiry)
    precondition(expired.free.isEmpty && expired.flag == nil)
    precondition(expired.noNextLabel == "availability unconfirmed")
    precondition(fresh.remainingFree(at: expiry).isEmpty)
    precondition(CalendarSpoken.whenFree(fresh, now: expiry) == "Free time is unconfirmed.")
    precondition(CalendarSpoken.whatsNext(fresh, now: expiry).contains("unconfirmed"))

    var scheduled = fresh
    scheduled.next = .init(
      id: "review", title: "Design review", startsAt: "2026-12-09T15:30:00Z",
      endsAt: "2026-12-09T16:00:00Z")
    precondition(scheduled.at(expiry).next?.title == "Design review")
    precondition(CalendarSpoken.whatsNext(scheduled, now: expiry).contains("Design review"))
    let locked = scheduled.busyTitles.at(expiry)
    precondition(locked.next?.title == "Busy" && locked.flag == nil && locked.free.isEmpty)

    var nearMidnight = fresh
    nearMidnight.timeZone = "Asia/Tokyo"
    nearMidnight.generatedAt = "2026-12-09T14:58:00Z"
    let beforeMidnight = now.addingTimeInterval(-60)
    precondition(nearMidnight.at(beforeMidnight).hasCompleteAvailability)
    precondition(nearMidnight.widgetDates(from: beforeMidnight).last == now)
    unconfirmed(nearMidnight)
    var invalid = fresh
    invalid.generatedAt = "invalid"
    unconfirmed(invalid)
  }

  static func denseTimeline(_ fresh: CalendarNow) {
    var dense = fresh
    let formatter = ISO8601DateFormatter()
    func stamp(_ seconds: Int) -> String {
      formatter.string(from: now.addingTimeInterval(Double(seconds)))
    }
    dense.happeningNow = (0..<50).map { index in
      .init(id: "now-\(index)", title: "Busy", startsAt: stamp(-120), endsAt: stamp(index + 1))
    }
    dense.later = (0..<50).map { index in
      .init(
        id: "later-\(index)", title: "Busy", startsAt: stamp(index + 51),
        endsAt: stamp(index + 101))
    }
    let dates = dense.widgetDates(from: now)
    precondition(dates.count == 120 && dates == Set(dates).sorted())
    precondition(dates.first == now && dates.contains(now.addingTimeInterval(900)))
    precondition(dates.last == parseDate("2026-12-10T00:00:00Z"))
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
    delayedRefresh(fresh)
    denseTimeline(fresh)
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
