import Foundation

// The iPhone's half of the Finances glance: reading it for the signed-in session, and what Siri
// says. Foundation only; symlinked into the iPhone widget target's `_shared` folder next to
// FinanceGlance.swift, and tested here by FinanceGlanceSessionTests.

/// Reads the Finances glance for one session generation. The generation is held through the
/// credential lookup, the request and the cache fallback, so a sign-out or account switch midway
/// never shows one person's money to another.
struct FinanceSessionReader {
  struct Result {
    let session: TodaySession
    let glance: FinanceGlance
    let timeZone: TimeZone
    /// True when this is a saved glance because a fresh one could not be read.
    let stale: Bool
    let locked: Bool
  }
  /// Several Finance widgets and Siri share one answer for this long.
  static let sharedFor: TimeInterval = 300

  let current: () -> TodaySession?
  let access: (String) -> MailWidgetAccess<MailWidgetCredentials>
  let cache: FinanceGlanceCache?
  let now: () -> Date
  let fetch: (TodaySession, MailWidgetCredentials) async throws -> FinanceGlance

  func load() async throws -> Result {
    guard let session = current() else {
      cache?.clear()
      throw TodayReadFailure.signedOut
    }
    let saved = cache?.read(identity: session.cacheKey)
    var fresh: FinanceGlance?
    var shared = false
    switch access(session.identity) {
    case .signedOut: throw TodayReadFailure.signedOut
    case .unavailable: throw TodayReadFailure.unavailable
    case .locked: break
    case .signedIn(let credentials):
      if let saved, abs(now().timeIntervalSince(saved.fetchedAt)) < Self.sharedFor {
        shared = true
        break
      }
      try session.requireCurrent(current())
      do {
        fresh = try await fetch(session, credentials)
      } catch let failure as TodayReadFailure {
        throw failure
      } catch {
        // A transport failure may use this generation's saved glance only.
      }
    }
    try session.requireCurrent(current())
    let locked: Bool
    switch access(session.identity) {
    case .signedIn: locked = false
    case .locked: locked = true
    case .signedOut: throw TodayReadFailure.signedOut
    case .unavailable: throw TodayReadFailure.unavailable
    }
    guard let glance = fresh ?? saved?.glance else {
      throw locked ? TodayReadFailure.locked : TodayReadFailure.unavailable
    }
    // Without the person's own calendar, "until Friday" could name the wrong day.
    guard let timeZone = glance.timeZone.flatMap(TimeZone.init(identifier:)) else {
      throw TodayReadFailure.unavailable
    }
    if let fresh { try? cache?.write(fresh, identity: session.cacheKey, fetchedAt: now()) }
    // The final check comes after the write, so a switch meanwhile still returns nothing.
    try session.requireCurrent(current())
    return Result(
      session: session, glance: glance, timeZone: timeZone, stale: fresh == nil && !shared,
      locked: locked)
  }
}

/// What Siri says about Finances. Every answer only reads: nothing here moves money or changes a
/// budget. On a locked iPhone, without the person's opt-in, it gives the verdict and nothing else.
struct FinanceSpoken {
  let glance: FinanceGlance
  let now: Date
  /// The answer comes from a saved glance rather than a fresh read.
  var stale = false
  /// True on a locked iPhone unless the person allowed amounts there.
  var hidesAmounts = false
  var timeZone: TimeZone = .current
  var locale: Locale = .current

  static let unlock = "Unlock your iPhone to hear that."

  init(
    _ glance: FinanceGlance, now: Date, stale: Bool = false, hidesAmounts: Bool = false,
    timeZone: TimeZone = .current, locale: Locale = .current
  ) {
    self.glance = glance
    self.now = now
    self.stale = stale
    self.hidesAmounts = hidesAmounts
    self.timeZone = timeZone
    self.locale = locale
  }

  private func money(_ cents: Int) -> String {
    FinanceMoney.format(cents: cents, currencyCode: glance.currencyCode, locale: locale)
  }
  private var isOutOfDate: Bool { glance.isOutOfDate(now: now, fromCache: stale) }
  /// Names the time of an old answer before giving it, so it is never heard as current.
  private func dated(_ answer: String) -> String {
    guard isOutOfDate else { return answer }
    return
      "\(FinanceGlanceText.asOf(glance, now: now, timeZone: timeZone, locale: locale)). \(answer)"
  }

  /// "Am I okay?" and "How much do I have left?": the verdict, then its one reason.
  var okay: String {
    guard hidesAmounts else {
      return FinanceGlanceText.spoken(
        glance, now: now, outOfDate: isOutOfDate, timeZone: timeZone, locale: locale)
    }
    switch glance.state {
    case .okay: return dated("You\u{2019}re okay.")
    case .headsUp: return dated("Heads up. Unlock your iPhone to hear why.")
    case .cantTell: return dated("Can\u{2019}t tell yet. Unlock your iPhone to hear why.")
    case .notSetUp:
      return FinanceGlanceText.spoken(glance, now: now, timeZone: timeZone, locale: locale)
    }
  }

  /// "Can I afford this?": always what is left afterwards or what it would cost, never a bare yes
  /// or no. Left to spend is the lowest balance before payday, so buying now lowers it by the
  /// whole price.
  func afford(cents price: Int, currencyCode: String) -> String {
    if hidesAmounts { return Self.unlock }
    guard price > 0 else { return "Tell me a price above zero." }
    guard glance.state.showsAmounts, let left = glance.leftToSpend else { return okay }
    guard let currency = glance.currencyCode, currency == currencyCode.uppercased() else {
      return
        "I can only check prices in \(glance.currencyCode ?? "your account\u{2019}s currency")."
    }
    let until =
      FinanceGlanceText.untilPhrase(left, now: now, timeZone: timeZone, locale: locale)
      .map { " \($0)" } ?? ""
    let (after, overflow) = left.amountCents.subtractingReportingOverflow(price)
    if overflow { return "That price is too large to check." }
    if after >= 0 { return dated("Yes. That leaves \(money(after))\(until).") }
    if left.amountCents < 0 {
      return dated(
        "You\u{2019}re already \(money(-left.amountCents)) short\(until). That would make it \(money(-after))."
      )
    }
    return dated("That would leave you \(money(-after)) short\(until).")
  }

  /// "How much is left for groceries?" for one flexible budget category.
  func left(for category: FinanceGlanceCategory) -> String {
    if hidesAmounts { return Self.unlock }
    let amount = money(abs(category.leftCents))
    return dated(
      category.isOver
        ? "\(category.name) is \(amount) over this month."
        : "\(amount) left for \(category.name) this month.")
  }

  /// The next bill, when it is due and whether it is covered before payday.
  var nextBill: String {
    if hidesAmounts { return Self.unlock }
    if glance.state == .notSetUp { return okay }
    guard let bill = glance.nextBill else {
      return dated("nohmi doesn\u{2019}t see a bill coming up.")
    }
    let amount = FinanceMoney.format(
      cents: bill.amountCents, currencyCode: bill.currencyCode ?? glance.currencyCode,
      locale: locale)
    let due =
      FinanceGlanceText.due(bill, now: now, timeZone: timeZone, locale: locale)
      .map { ", \($0.prefix(1).lowercased() + $0.dropFirst())" } ?? ""
    let covered =
      bill.coveredBeforePayday.map {
        $0 ? " It\u{2019}s covered before payday." : " It isn\u{2019}t covered before payday."
      } ?? ""
    return dated("\(bill.name), \(amount)\(due).\(covered)")
  }

  /// The payday that left to spend runs to.
  var payday: String {
    if hidesAmounts { return Self.unlock }
    guard glance.state.showsAmounts, let left = glance.leftToSpend,
      let day = FinanceGlanceText.until(
        left.untilDate, now: now, timeZone: timeZone, locale: locale)
    else { return okay }
    if day == "today" {
      return dated("Your paycheck is due but hasn\u{2019}t shown up yet.")
    }
    return dated("Your next payday is \(day).")
  }

  /// Progress on the person's top goal. The glance has no forecast, so this promises none.
  var goal: String {
    if hidesAmounts { return Self.unlock }
    if glance.state == .notSetUp { return okay }
    guard let goal = glance.goal else { return "You don\u{2019}t have an active money goal." }
    guard
      let progress = FinanceGlanceText.goalProgress(
        goal, currencyCode: glance.currencyCode, locale: locale)
    else { return "Open nohmi to see \(goal.name)." }
    let date =
      FinanceGlanceText.goalDate(goal, locale: locale)
      .map { " The target date is \($0.dropFirst(3))." } ?? ""
    return dated("\(goal.name): \(progress).\(date)")
  }

  /// How many Finances questions wait. A count is safe to say on a locked iPhone.
  var questions: String {
    if glance.state == .notSetUp { return okay }
    switch glance.openQuestions {
    case 0: return dated("Finances has no questions for you.")
    case 1: return dated("Finances has 1 question for you.")
    default: return dated("Finances has \(glance.openQuestions) questions for you.")
    }
  }

  /// Why Finances could not be read.
  static func failure(_ error: Error) -> String {
    switch error {
    case TodayReadFailure.signedOut: return "Open nohmi and sign in to check Finances."
    case TodayReadFailure.locked: return "Unlock your iPhone so nohmi can check Finances."
    default: return "nohmi couldn\u{2019}t check Finances right now."
    }
  }
}

extension FinanceSessionReader.Result {
  func spoken(now: Date, showAmountsWhenLocked: Bool, locale: Locale = .current) -> FinanceSpoken {
    FinanceSpoken(
      glance, now: now, stale: stale, hidesAmounts: locked && !showAmountsWhenLocked,
      timeZone: timeZone, locale: locale)
  }
}

enum FinancePrice {
  /// A spoken or typed price in cents, or nil when it isn't a price nohmi can check.
  static func cents(_ amount: Decimal) -> Int? {
    guard amount.isFinite, amount > 0, amount <= 1_000_000_000 else { return nil }
    var value = amount * 100
    var rounded = Decimal()
    // Round up, so a fraction of a cent never makes a price look cheaper.
    NSDecimalRound(&rounded, &value, 0, .up)
    return NSDecimalNumber(decimal: rounded).intValue
  }
}
