import SwiftUI
import WidgetKit

// Finances on the iPhone. The Home Screen layouts are shared with the Mac
// (FinanceWidgetContent.swift); this file adds the Lock Screen and how the iPhone reads and links.
// Lock Screen widgets give the verdict only, with no amounts or bill names, unless "Show amounts
// when locked" is on. Home Screen amounts are privacy-sensitive, so StandBy and a locked Today
// View redact them under the same setting.

enum FinanceWidgetBackend {
  static var hidesAmountsWhenLocked: Bool { !FinanceWidgetSettings.showAmountsWhenLocked }

  static func url(_ route: FinanceWidgetRoute) -> URL {
    switch route {
    case .overview, .settings: return URL(string: "personal-os://finances")!
    case .setup: return URL(string: "personal-os://finance-setup")!
    case .budget, .goal: return URL(string: "personal-os://finances/plan")!
    case .bills: return URL(string: "personal-os://finance-cashflow?view=bills")!
    }
  }

  /// The session signed in now. Everything drawn or answered belongs to exactly one session.
  static var identity: String? { NohmiWidgetAPI.current?.cacheKey }
  static let changedSession = FinanceEntry.Message(
    title: "Open nohmi to refresh", detail: "Your session changed.")

  /// A queued entry shows only while the session it was read for is still the current one.
  static func current(_ entry: FinanceEntry) -> FinanceEntry.State {
    guard let read = entry.identity, read != identity else { return entry.display }
    return .message(changedSession)
  }

  static func message(for error: Error) -> FinanceEntry.Message {
    switch error {
    case TodayReadFailure.signedOut: return FinanceEntry.signedOut
    case TodayReadFailure.locked:
      return FinanceEntry.Message(
        title: "Unlock to check", detail: "nohmi reads Finances once your iPhone is unlocked.")
    default: return FinanceEntry.unavailable
    }
  }

  static func entry(now: Date) async -> FinanceEntry {
    do {
      let result = try await FinanceGlanceLoader.load()
      return FinanceEntry(
        date: now, display: .ready(result.glance, fromCache: result.stale),
        timeZone: result.timeZone, identity: result.session.cacheKey)
    } catch {
      return FinanceEntry(date: now, display: .message(message(for: error)))
    }
  }

  // MARK: "Needs you"

  static var answers: FinanceAnswerStore? {
    FinanceWidgetSettings.cache.map { FinanceAnswerStore(container: $0.container) }
  }
  static func forgetGlance() { FinanceWidgetSettings.cache?.clear() }
  static func requireIdentity() throws -> String {
    guard let identity else {
      answers?.clear()
      throw TodayReadFailure.signedOut
    }
    return identity
  }
  static func client(_ rendered: String) -> FinanceQuestionClient {
    FinanceQuestionClient(identity: rendered) { method, path, body in
      guard let session = NohmiWidgetAPI.current, session.cacheKey == rendered else {
        throw FinanceQuestionFailure.switched
      }
      return try await NohmiWidgetAPI.request(method, path, body: body, as: session)
    }
  }
}

extension FinanceEntry {
  /// The glance and whether it is out of date, when there is one to show.
  var glance: (glance: FinanceGlance, outOfDate: Bool)? {
    guard case .ready(let glance, let fromCache) = state else { return nil }
    return (glance, glance.isOutOfDate(now: date, fromCache: fromCache))
  }
  var messageTitle: String {
    if case .message(let message) = state { return message.title }
    return ""
  }
  /// Days until payday, or 0 while a due paycheck hasn't shown up.
  fileprivate func payday(_ glance: FinanceGlance) -> Int? {
    guard glance.state.showsAmounts, let left = glance.leftToSpend,
      let days = FinanceGlanceText.days(to: left.untilDate, now: date, timeZone: timeZone),
      days >= 0
    else { return nil }
    return days
  }
  func asOf(_ glance: FinanceGlance) -> String {
    FinanceGlanceText.asOf(glance, now: date, timeZone: timeZone)
  }
}

/// One line above the clock: the verdict, or its line when amounts are allowed.
struct FinanceVerdictInline: View {
  let entry: FinanceEntry
  var body: some View {
    if let (glance, outOfDate) = entry.glance {
      if outOfDate, glance.state != .notSetUp {
        // One line can't hold both an amount and its age, so an old answer keeps only the verdict.
        Text("\(glance.state.headline) · \(entry.asOf(glance))")
      } else if !FinanceWidgetBackend.hidesAmountsWhenLocked, glance.state.showsAmounts,
        let line = FinanceGlanceText.leftToSpendLine(
          glance, now: entry.date, timeZone: entry.timeZone)
      {
        Text(line)
      } else {
        Text(glance.state.headline)
      }
    } else {
      Text(entry.messageTitle)
    }
  }
}

/// The verdict over the days until payday, which give no amount away.
struct FinanceVerdictRectangular: View {
  let entry: FinanceEntry
  var body: some View {
    if let (glance, outOfDate) = entry.glance {
      let payday = entry.payday(glance)
      WidgetLockRectangle(
        title: glance.state.headline, detail: detail(glance, payday),
        note: outOfDate && glance.state != .notSetUp ? entry.asOf(glance) : nil,
        marks: payday.map { WidgetArt.Lock.days(untilPayday: $0) } ?? [])
    } else {
      WidgetLockRectangle(title: "Finances", detail: entry.messageTitle)
    }
  }
  private func detail(_ glance: FinanceGlance, _ payday: Int?) -> String? {
    if !FinanceWidgetBackend.hidesAmountsWhenLocked {
      return FinanceGlanceText.line(glance, now: entry.date, timeZone: entry.timeZone)
    }
    if glance.state != .okay { return "Open nohmi to see why" }
    return payday.map {
      $0 == 0 ? "Waiting for your paycheck" : $0 == 1 ? "1 day to payday" : "\($0) days to payday"
    }
  }
}

/// A check mark only for a fresh "You're okay"; an old answer can't vouch for now.
struct FinanceVerdictCircular: View {
  let entry: FinanceEntry
  private var mark: (symbol: String, label: String) {
    guard let (glance, outOfDate) = entry.glance else { return ("lock", entry.messageTitle) }
    if outOfDate, glance.state != .notSetUp {
      return ("clock", "\(glance.state.headline). \(entry.asOf(glance))")
    }
    switch glance.state {
    case .okay: return ("checkmark", glance.state.headline)
    case .headsUp: return ("exclamationmark", glance.state.headline)
    case .cantTell: return ("questionmark", glance.state.headline)
    case .notSetUp: return ("plus", glance.state.headline)
    }
  }
  var body: some View {
    ZStack {
      AccessoryWidgetBackground()
      Image(systemName: mark.symbol).font(.title3.weight(.semibold)).widgetAccentable()
    }
    .containerBackground(.clear, for: .widget)
    .accessibilityElement(children: .ignore)
    .accessibilityLabel(Text("Finances: \(mark.label)"))
  }
}

/// The next bill, standing on its day before payday.
struct FinanceNextBillRectangular: View {
  let entry: FinanceEntry
  var body: some View {
    if let (glance, outOfDate) = entry.glance {
      let old = outOfDate && glance.state != .notSetUp ? entry.asOf(glance) : nil
      if glance.state != .notSetUp, let bill = glance.nextBill {
        let hides = FinanceWidgetBackend.hidesAmountsWhenLocked
        let due = FinanceGlanceText.due(bill, now: entry.date, timeZone: entry.timeZone)
        let amount = FinanceMoney.format(
          cents: bill.amountCents, currencyCode: bill.currencyCode ?? glance.currencyCode)
        let day = FinanceGlanceText.days(
          to: bill.dueDate, now: entry.date, timeZone: entry.timeZone)
        WidgetLockRectangle(
          title: hides ? "Next bill" : "\(bill.name), \(amount)", detail: due,
          // Coming up short is worth more than the drawing.
          note: old ?? (bill.coveredBeforePayday == false ? "Not covered before payday" : nil),
          marks: day.map {
            WidgetArt.Lock.days(untilPayday: entry.payday(glance) ?? 0, bill: max(0, $0))
          } ?? [])
      } else {
        WidgetLockRectangle(
          title: glance.state == .notSetUp ? glance.state.headline : "No bill coming up", note: old)
      }
    } else {
      WidgetLockRectangle(title: "Next bill", detail: entry.messageTitle)
    }
  }
}

/// How far up the mountain the savings are: a share, never an amount or the goal's name.
struct FinanceGoalCircular: View {
  let entry: FinanceEntry
  var body: some View {
    if let (glance, outOfDate) = entry.glance, let share = glance.goal?.savedFraction,
      glance.currencyCode != nil
    {
      let percent = Int(share * 100)
      WidgetLockCircle(
        marks: WidgetArt.Lock.summit(share: share),
        label: "Savings goal, \(percent) percent"
          + (outOfDate ? ". \(entry.asOf(glance))" : ""), dim: outOfDate)
    } else {
      WidgetLockCircle(
        marks: WidgetArt.Lock.summit(share: nil),
        label: entry.glance == nil ? entry.messageTitle : "No goal yet", dim: true)
    }
  }
}

struct FinanceWidgetView: View {
  let entry: FinanceEntry
  let kind: FinanceWidgetKind
  @Environment(\.widgetFamily) private var family
  var body: some View {
    content.widgetURL(FinanceWidgetBackend.url(FinanceWidgetContent.route(entry, kind: kind)))
  }
  @ViewBuilder private var content: some View {
    switch family {
    case .accessoryInline where kind == .leftToSpend,
      .accessoryRectangular where kind == .leftToSpend,
      .accessoryCircular where kind == .leftToSpend:
      FinanceLeftToSpendLock(entry: entry, family: family)
    case .accessoryInline: FinanceVerdictInline(entry: entry)
    case .accessoryCircular:
      if kind == .goal {
        FinanceGoalCircular(entry: entry)
      } else {
        FinanceVerdictCircular(entry: entry)
      }
    case .accessoryRectangular:
      if kind == .nextBill {
        FinanceNextBillRectangular(entry: entry)
      } else {
        FinanceVerdictRectangular(entry: entry)
      }
    default: FinanceWidgetContent(entry: entry, kind: kind, family: family)
    }
  }
}

struct FinanceVerdictWidget: Widget {
  var body: some WidgetConfiguration {
    StaticConfiguration(kind: "app.personal-os.mobile.finance-verdict", provider: FinanceProvider())
    {
      FinanceWidgetView(entry: $0, kind: .verdict)
    }
    .configurationDisplayName("Am I okay?")
    .description("Your Finances verdict in one line. Amounts stay off a locked iPhone.")
    .supportedFamilies(.everySize)
    .contentMarginsDisabled()
  }
}

struct FinanceLeftToSpendWidget: Widget {
  var body: some WidgetConfiguration {
    StaticConfiguration(
      kind: "app.personal-os.mobile.finance-left-to-spend", provider: FinanceProvider()
    ) { FinanceWidgetView(entry: $0, kind: .leftToSpend) }
    .configurationDisplayName("Left to spend")
    .description("What's left in your flexible categories until payday. Never rent or bills.")
    .supportedFamilies(.everySize)
    .contentMarginsDisabled()
  }
}

struct FinanceNextBillWidget: Widget {
  var body: some WidgetConfiguration {
    StaticConfiguration(
      kind: "app.personal-os.mobile.finance-next-bill", provider: FinanceProvider()
    ) { FinanceWidgetView(entry: $0, kind: .nextBill) }
    .configurationDisplayName("Next bill")
    .description("Your next bill and whether it's covered before payday.")
    .supportedFamilies([.systemSmall, .systemMedium, .accessoryRectangular])
    .contentMarginsDisabled()
  }
}

struct FinanceGoalWidget: Widget {
  var body: some WidgetConfiguration {
    StaticConfiguration(kind: "app.personal-os.mobile.finance-goal", provider: FinanceProvider()) {
      FinanceWidgetView(entry: $0, kind: .goal)
    }
    .configurationDisplayName("Goal")
    .description("Progress on your top savings goal.")
    .supportedFamilies([.systemSmall, .systemMedium, .accessoryCircular])
    .contentMarginsDisabled()
  }
}
