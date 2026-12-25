import Foundation

// The Finances glance (`GET /v1/finances/glance`) as widgets and App Intents read it. Foundation
// only, so the same file builds into the Mac widget bundle and the iPhone app and widgets.
// Every surface answers "Am I okay?" in words first; amounts only support the verdict.

enum FinanceVerdict: String, Codable, Equatable {
  case okay
  case headsUp = "heads_up"
  case cantTell = "cant_tell"
  case notSetUp = "not_set_up"

  /// An unknown or missing state is never read as good news.
  init(raw: String?) { self = raw.flatMap(FinanceVerdict.init(rawValue:)) ?? .cantTell }

  var headline: String {
    switch self {
    case .okay: return "You\u{2019}re okay"
    case .headsUp: return "Heads up"
    case .cantTell: return "Can\u{2019}t tell yet"
    case .notSetUp: return "Set up Finances"
    }
  }
  /// Whether this verdict may show any amount. "Can't tell" never vouches for a number.
  var showsAmounts: Bool { self == .okay || self == .headsUp }
}

struct FinanceLeftToSpend: Codable, Equatable {
  var amountCents: Int
  var untilDate: String
}
struct FinanceGlanceCategory: Codable, Equatable, Identifiable {
  var categoryId: String
  var name: String
  var budgetCents: Int
  var spentCents: Int
  var leftCents: Int
  var id: String { categoryId }
  /// Spent share of the budget, clamped to 0...1 for a progress bar.
  var spentFraction: Double {
    guard budgetCents > 0 else { return spentCents > 0 ? 1 : 0 }
    return min(1, max(0, Double(spentCents) / Double(budgetCents)))
  }
  var isOver: Bool { leftCents < 0 }
}
struct FinanceNextBill: Codable, Equatable {
  var name: String
  var amountCents: Int
  var dueDate: String
  var currencyCode: String? = nil
  var coveredBeforePayday: Bool?
}
struct FinanceGlanceGoal: Codable, Equatable {
  var goalId: String
  var name: String
  var savedCents: Int
  var targetCents: Int?
  var targetDate: String?
  /// Saved share of the target, clamped to 0...1; nil without a target to measure against.
  var savedFraction: Double? {
    guard let targetCents, targetCents > 0 else { return nil }
    return min(1, max(0, Double(savedCents) / Double(targetCents)))
  }
}
/// What is due on one day before payday. A total, never a bill's name.
struct FinanceBillsDay: Codable, Equatable {
  var dueDate: String
  var amountCents: Int
}
struct FinanceVerdictChange: Codable, Equatable {
  /// Null for the first verdict ever stored.
  var from: String?
  var to: String
  var changedAt: String
}

struct FinanceGlance: Codable, Equatable {
  var state: FinanceVerdict
  var headline: String
  var reason: String?
  var reasonCode: String
  var currencyCode: String?
  var leftToSpend: FinanceLeftToSpend?
  var categories: [FinanceGlanceCategory]
  var nextBill: FinanceNextBill?
  /// Every bill left to spend already set aside, by day. Nil when nohmi can't lay them out, or from
  /// an older server.
  var billsToPayday: [FinanceBillsDay]?
  var openQuestions: Int
  var goal: FinanceGlanceGoal?
  var computedAt: String?
  /// The person's planning time zone, which the glance's dates are days in.
  var timeZone: String?
  var lastVerdictChange: FinanceVerdictChange?

  init(
    state: FinanceVerdict, headline: String? = nil, reason: String? = nil, reasonCode: String = "",
    currencyCode: String? = "USD", leftToSpend: FinanceLeftToSpend? = nil,
    categories: [FinanceGlanceCategory] = [], nextBill: FinanceNextBill? = nil,
    billsToPayday: [FinanceBillsDay]? = nil, openQuestions: Int = 0, goal: FinanceGlanceGoal? = nil, computedAt: String?,
    timeZone: String? = nil, lastVerdictChange: FinanceVerdictChange? = nil
  ) {
    self.state = state
    self.headline = headline ?? state.headline
    self.reason = reason
    self.reasonCode = reasonCode
    self.currencyCode = currencyCode
    self.leftToSpend = leftToSpend
    self.categories = Array(categories.prefix(4))
    self.nextBill = nextBill
    self.billsToPayday = billsToPayday
    self.openQuestions = openQuestions
    self.goal = goal
    self.computedAt = computedAt
    self.timeZone = timeZone
    self.lastVerdictChange = lastVerdictChange
  }

  private enum CodingKeys: String, CodingKey {
    case state, headline, reason, reasonCode, currencyCode, leftToSpend, categories, nextBill,
      billsToPayday, openQuestions, goal, computedAt, timeZone, lastVerdictChange
  }

  /// Lenient: unknown fields and reason codes are ignored, malformed optional parts are dropped,
  /// and an unknown state reads as "can't tell".
  init(from decoder: Decoder) throws {
    let c = try decoder.container(keyedBy: CodingKeys.self)
    state = FinanceVerdict(raw: try? c.decodeIfPresent(String.self, forKey: .state))
    headline = state.headline
    reason = Self.trimmed(try? c.decodeIfPresent(String.self, forKey: .reason))
    reasonCode = (try? c.decodeIfPresent(String.self, forKey: .reasonCode)) ?? ""
    currencyCode = Self.trimmed(try? c.decodeIfPresent(String.self, forKey: .currencyCode))
    if let code = currencyCode, !Locale.Currency.isoCurrencies.contains(Locale.Currency(code)) { currencyCode = nil }
    leftToSpend = currencyCode == nil ? nil : try? c.decodeIfPresent(FinanceLeftToSpend.self, forKey: .leftToSpend)
    let rows = (try? c.decodeIfPresent([Lossy<FinanceGlanceCategory>].self, forKey: .categories))
    categories = currencyCode == nil ? [] : Array((rows ?? []).compactMap(\.value).prefix(4))
    nextBill = try? c.decodeIfPresent(FinanceNextBill.self, forKey: .nextBill)
    // One unreadable day would leave a hill that ends in the wrong place, so it is all or nothing.
    billsToPayday =
      currencyCode == nil
      ? nil : try? c.decodeIfPresent([FinanceBillsDay].self, forKey: .billsToPayday)
    openQuestions = max(0, (try? c.decodeIfPresent(Int.self, forKey: .openQuestions)) ?? 0)
    goal = try? c.decodeIfPresent(FinanceGlanceGoal.self, forKey: .goal)
    computedAt = try? c.decodeIfPresent(String.self, forKey: .computedAt)
    timeZone = Self.trimmed(try? c.decodeIfPresent(String.self, forKey: .timeZone))
    lastVerdictChange = try? c.decodeIfPresent(FinanceVerdictChange.self, forKey: .lastVerdictChange)
  }

  private struct Lossy<T: Decodable>: Decodable {
    var value: T?
    init(from decoder: Decoder) throws { value = try? T(from: decoder) }
  }
  private static func trimmed(_ raw: String??) -> String? {
    guard let raw = raw ?? nil else { return nil }
    let value = raw.trimmingCharacters(in: .whitespacesAndNewlines)
    return value.isEmpty ? nil : value
  }

  /// Decodes the API's `{ "glance": … }` body or a bare glance.
  static func decode(_ data: Data) throws -> FinanceGlance {
    struct Envelope: Decodable { var glance: FinanceGlance }
    guard let object = try JSONSerialization.jsonObject(with: data) as? [String: Any] else {
      throw NativeError.message("Unexpected Finances response")
    }
    let decoder = JSONDecoder()
    if object["glance"] is [String: Any] {
      return try decoder.decode(Envelope.self, from: data).glance
    }
    guard object["state"] != nil else { throw NativeError.message("Unexpected Finances response") }
    return try decoder.decode(FinanceGlance.self, from: data)
  }

  /// Older than three hours is out of date, whatever the source.
  static let freshFor: TimeInterval = 3 * 3600
  func isOutOfDate(now: Date, fromCache: Bool) -> Bool {
    guard let computed = parseDate(computedAt) else { return true }
    return fromCache || now.timeIntervalSince(computed) > Self.freshFor
  }
}

enum FinanceMoney {
  /// "$310", "$310.50", "-$12": whole amounts drop the cents.
  static func format(cents: Int, currencyCode: String?, locale: Locale = .current) -> String {
    guard let currencyCode, Locale.Currency.isoCurrencies.contains(Locale.Currency(currencyCode)) else { return "—" }
    let f = NumberFormatter()
    f.numberStyle = .currency
    f.locale = locale
    f.currencyCode = currencyCode
    let whole = cents % 100 == 0
    f.minimumFractionDigits = whole ? 0 : 2
    f.maximumFractionDigits = whole ? 0 : 2
    let magnitude = Decimal(abs(cents)) / 100
    let text = f.string(from: magnitude as NSDecimalNumber) ?? "\(abs(cents) / 100)"
    return cents < 0 ? "-" + text : text
  }
  /// "$45 left" or "$12 over": an overspend is said in words, never only as a minus sign.
  static func leftOrOver(cents: Int, currencyCode: String?, locale: Locale = .current) -> String {
    let amount = format(cents: abs(cents), currencyCode: currencyCode, locale: locale)
    return cents < 0 ? "\(amount) over" : "\(amount) left"
  }
}

enum FinanceGlanceText {
  /// Whole days from today to a date, negative once it has passed.
  static func days(to date: String, now: Date, timeZone: TimeZone = .current) -> Int? {
    var calendar = Calendar(identifier: .gregorian)
    calendar.timeZone = timeZone
    let parts = date.split(separator: "-").compactMap { Int($0) }
    guard parts.count == 3,
      let day = calendar.date(from: DateComponents(year: parts[0], month: parts[1], day: parts[2]))
    else { return nil }
    return calendar.dateComponents([.day], from: calendar.startOfDay(for: now), to: day).day
  }
  /// "today", "tomorrow", "Friday", or "Dec 14" for the left-to-spend date.
  static func until(
    _ date: String, now: Date, timeZone: TimeZone = .current, locale: Locale = .current
  ) -> String? {
    var calendar = Calendar(identifier: .gregorian)
    calendar.timeZone = timeZone
    let parts = date.split(separator: "-").compactMap { Int($0) }
    guard parts.count == 3,
      let day = calendar.date(from: DateComponents(year: parts[0], month: parts[1], day: parts[2]))
    else { return nil }
    let days =
      calendar.dateComponents([.day], from: calendar.startOfDay(for: now), to: day).day ?? 0
    if days == 0 { return "today" }
    if days == 1 { return "tomorrow" }
    let f = DateFormatter()
    f.timeZone = timeZone
    f.locale = locale
    f.setLocalizedDateFormatFromTemplate(days > 1 && days < 7 ? "EEEE" : "MMMd")
    return f.string(from: day)
  }
  /// "until Friday", or nil when the date can't be read. The glance runs to today only while a due
  /// paycheck hasn't shown up, so that day is the wait the app names, never today's allowance.
  static func untilPhrase(
    _ left: FinanceLeftToSpend, now: Date, timeZone: TimeZone = .current, locale: Locale = .current
  ) -> String? {
    until(left.untilDate, now: now, timeZone: timeZone, locale: locale).map {
      $0 == "today" ? "until your paycheck arrives" : "until \($0)"
    }
  }
  /// "$310 left until Friday" or "$12 over until Friday".
  static func leftToSpendLine(
    _ glance: FinanceGlance, now: Date, timeZone: TimeZone = .current, locale: Locale = .current
  ) -> String? {
    guard glance.currencyCode != nil, glance.state.showsAmounts, let left = glance.leftToSpend else { return nil }
    let amount = FinanceMoney.leftOrOver(
      cents: left.amountCents, currencyCode: glance.currencyCode, locale: locale)
    guard let until = untilPhrase(left, now: now, timeZone: timeZone, locale: locale) else {
      return amount
    }
    return "\(amount) \(until)"
  }
  /// The one calm line under the headline. "Can't tell" never falls back to an amount.
  static func line(
    _ glance: FinanceGlance, now: Date, timeZone: TimeZone = .current, locale: Locale = .current
  ) -> String? {
    if let reason = glance.reason { return reason }
    switch glance.state {
    case .okay, .headsUp:
      return leftToSpendLine(glance, now: now, timeZone: timeZone, locale: locale)
    case .cantTell: return "Open nohmi to see why."
    case .notSetUp: return "Connect an account to get a daily answer."
    }
  }
  /// "Due Thursday", or "Was due Dec 3" for an unpaid bill whose date has passed.
  static func due(
    _ bill: FinanceNextBill, now: Date, timeZone: TimeZone = .current, locale: Locale = .current
  ) -> String? {
    var calendar = Calendar(identifier: .gregorian)
    calendar.timeZone = timeZone
    let today = calendar.dateComponents([.year, .month, .day], from: now)
    let key = String(format: "%04d-%02d-%02d", today.year ?? 0, today.month ?? 0, today.day ?? 0)
    return until(bill.dueDate, now: now, timeZone: timeZone, locale: locale).map {
      bill.dueDate < key ? "Was due \($0)" : "Due \($0)"
    }
  }
  /// Whether the bill is covered, or nil when nohmi can't say.
  static func coverage(_ bill: FinanceNextBill) -> String? {
    bill.coveredBeforePayday.map { $0 ? "Covered before payday" : "Not covered before payday" }
  }
  /// "$1,250 of $3,000", or "$1,250 saved" without a target; nil when the currency is unknown.
  static func goalProgress(
    _ goal: FinanceGlanceGoal, currencyCode: String?, locale: Locale = .current
  ) -> String? {
    guard currencyCode != nil else { return nil }
    let saved = FinanceMoney.format(cents: goal.savedCents, currencyCode: currencyCode, locale: locale)
    guard let target = goal.targetCents else { return "\(saved) saved" }
    return
      "\(saved) of \(FinanceMoney.format(cents: target, currencyCode: currencyCode, locale: locale))"
  }
  /// "By Sep 1, 2027": a goal's target date, always with its year.
  static func goalDate(_ goal: FinanceGlanceGoal, locale: Locale = .current) -> String? {
    let parts = (goal.targetDate ?? "").split(separator: "-").compactMap { Int($0) }
    var calendar = Calendar(identifier: .gregorian)
    calendar.timeZone = TimeZone(identifier: "UTC")!
    guard parts.count == 3,
      let day = calendar.date(from: DateComponents(year: parts[0], month: parts[1], day: parts[2]))
    else { return nil }
    let f = DateFormatter()
    f.timeZone = calendar.timeZone
    f.locale = locale
    f.setLocalizedDateFormatFromTemplate("yMMMd")
    return "By \(f.string(from: day))"
  }
  /// "As of 9:40 AM", with the day when it isn't today.
  static func asOf(
    _ glance: FinanceGlance, now: Date, timeZone: TimeZone = .current, locale: Locale = .current
  ) -> String {
    guard let at = parseDate(glance.computedAt) else { return "Not updated yet" }
    var calendar = Calendar(identifier: .gregorian)
    calendar.timeZone = timeZone
    let f = DateFormatter()
    f.timeZone = timeZone
    f.locale = locale
    if calendar.isDate(at, inSameDayAs: now) {
      f.dateStyle = .none
      f.timeStyle = .short
    } else {
      f.setLocalizedDateFormatFromTemplate("MMMdjmm")
    }
    return "As of \(f.string(from: at))"
  }
  static func sentence(_ text: String) -> String {
    var value = text.trimmingCharacters(in: .whitespacesAndNewlines)
    while let last = value.last, ".!?".contains(last) { value.removeLast() }
    return value
  }
  /// Siri's answer to "Am I okay?": the verdict, then its one reason. Never moves money.
  static func spoken(
    _ glance: FinanceGlance, now: Date, outOfDate: Bool = false, timeZone: TimeZone = .current,
    locale: Locale = .current
  ) -> String {
    let answer: String
    switch glance.state {
    case .okay:
      let detail = line(glance, now: now, timeZone: timeZone, locale: locale)
      answer = detail.map { "\(glance.state.headline). \(sentence($0))." } ?? "\(glance.state.headline)."
    case .headsUp:
      let detail = line(glance, now: now, timeZone: timeZone, locale: locale)
      answer = detail.map { "Heads up: \(sentence($0))." } ?? "Heads up. Open nohmi to see why."
    case .cantTell:
      answer = glance.reason.map { "Can\u{2019}t tell yet: \(sentence($0))." } ?? "Can\u{2019}t tell yet."
    case .notSetUp:
      answer = "Finances isn\u{2019}t set up yet. Open nohmi to set it up."
    }
    guard outOfDate, glance.state != .notSetUp else { return answer }
    return "\(asOf(glance, now: now, timeZone: timeZone, locale: locale)). \(answer)"
  }
}

/// The last glance read for one signed-in identity, kept in the App Group so a failed refresh
/// shows the previous answer marked "As of …" rather than nothing, and so several widgets can
/// share one request. Holds a single identity; a different identity never reads it.
struct FinanceGlanceCache {
  let container: URL
  var url: URL { container.appendingPathComponent("personal-os-finance-glance-v1.json") }
  struct Entry: Codable, Equatable {
    var identity: String
    var fetchedAt: Date
    var glance: FinanceGlance
  }
  func read(identity: String) -> Entry? {
    guard let attributes = try? url.resourceValues(forKeys: [.fileSizeKey, .isSymbolicLinkKey]),
      attributes.isSymbolicLink != true, (attributes.fileSize ?? 0) <= 64 * 1024,
      let data = try? Data(contentsOf: url),
      let entry = try? JSONDecoder().decode(Entry.self, from: data), entry.identity == identity
    else { return nil }
    return entry
  }
  func write(_ glance: FinanceGlance, identity: String, fetchedAt: Date = Date()) throws {
    let data = try JSONEncoder().encode(Entry(identity: identity, fetchedAt: fetchedAt, glance: glance))
    try data.write(to: url, options: [.atomic, .completeFileProtectionUntilFirstUserAuthentication])
    try FileManager.default.setAttributes([.posixPermissions: 0o600], ofItemAtPath: url.path)
  }
  func clear() { try? FileManager.default.removeItem(at: url) }
}

enum FinanceWidgetFailure: Error { case signedOut, financesOff, needsKeychain, unavailable }

struct FinanceWidgetResult {
  let glance: FinanceGlance
  let identity: String
  let timeZone: TimeZone
  let fromCache: Bool
}
