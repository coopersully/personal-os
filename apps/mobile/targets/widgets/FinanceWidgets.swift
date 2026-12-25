import SwiftUI
import WidgetKit

// Finances on the iPhone. The Home Screen layouts are shared with the Mac
// (FinanceWidgetContent.swift); this file adds the Lock Screen and how the iPhone reads and links.
// Lock Screen widgets give the verdict only, with no amounts or bill names, unless "Show amounts
// when locked" is on. Home Screen amounts are privacy-sensitive, so StandBy and a locked Today
// View redact them under the same setting.

enum FinanceWidgetBackend {
  static var accent: Color { Color("FinancesAccent") }
  static var foreground: Color { .primary }
  static var secondary: Color { .secondary }
  static var track: Color { Color.primary.opacity(0.12) }
  static var hidesAmountsWhenLocked: Bool { !FinanceWidgetSettings.showAmountsWhenLocked }

  static func url(_ route: FinanceWidgetRoute) -> URL {
    switch route {
    case .overview, .settings: return URL(string: "personal-os://finances")!
    case .setup: return URL(string: "personal-os://finance-setup")!
    case .budget: return URL(string: "personal-os://finances/plan")!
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
  fileprivate var glance: (glance: FinanceGlance, outOfDate: Bool)? {
    guard case .ready(let glance, let fromCache) = state else { return nil }
    return (glance, glance.isOutOfDate(now: date, fromCache: fromCache))
  }
  fileprivate var messageTitle: String {
    if case .message(let message) = state { return message.title }
    return ""
  }
  fileprivate func asOf(_ glance: FinanceGlance) -> String {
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

struct FinanceVerdictRectangular: View {
  let entry: FinanceEntry
  var body: some View {
    VStack(alignment: .leading, spacing: 1) {
      if let (glance, outOfDate) = entry.glance {
        Text(glance.state.headline).font(.headline).widgetAccentable().lineLimit(1)
        if !FinanceWidgetBackend.hidesAmountsWhenLocked,
          let line = FinanceGlanceText.line(glance, now: entry.date, timeZone: entry.timeZone)
        {
          Text(line).font(.caption).lineLimit(outOfDate ? 1 : 2)
        } else if glance.state != .okay {
          Text("Open nohmi to see why").font(.caption).lineLimit(1)
        }
        if outOfDate, glance.state != .notSetUp {
          Text(entry.asOf(glance)).font(.caption).foregroundStyle(.secondary).lineLimit(1)
        }
      } else {
        Text("Finances").font(.headline).widgetAccentable()
        Text(entry.messageTitle).font(.caption).lineLimit(1)
      }
    }
    .frame(maxWidth: .infinity, alignment: .leading)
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
    .accessibilityElement(children: .ignore)
    .accessibilityLabel(Text("Finances: \(mark.label)"))
  }
}

struct FinanceNextBillRectangular: View {
  let entry: FinanceEntry
  var body: some View {
    VStack(alignment: .leading, spacing: 1) {
      if let (glance, outOfDate) = entry.glance {
        if glance.state == .notSetUp {
          Text(glance.state.headline).font(.headline).widgetAccentable()
        } else if let bill = glance.nextBill {
          let due = FinanceGlanceText.due(bill, now: entry.date, timeZone: entry.timeZone)
          if FinanceWidgetBackend.hidesAmountsWhenLocked {
            Text("Next bill").font(.headline).widgetAccentable()
            if let due { Text(due).font(.caption).lineLimit(1) }
          } else {
            Text(bill.name).font(.headline).widgetAccentable().lineLimit(1)
            Text(
              [
                FinanceMoney.format(
                  cents: bill.amountCents, currencyCode: bill.currencyCode ?? glance.currencyCode),
                due,
              ].compactMap { $0 }.joined(separator: " · ")
            ).font(.caption).lineLimit(1)
          }
          if outOfDate {
            Text(entry.asOf(glance)).font(.caption).foregroundStyle(.secondary).lineLimit(1)
          } else if let coverage = FinanceGlanceText.coverage(bill) {
            Text(coverage).font(.caption).foregroundStyle(.secondary).lineLimit(1)
          }
        } else {
          Text("No bill coming up").font(.headline).widgetAccentable()
          if outOfDate { Text(entry.asOf(glance)).font(.caption).foregroundStyle(.secondary) }
        }
      } else {
        Text("Next bill").font(.headline).widgetAccentable()
        Text(entry.messageTitle).font(.caption).lineLimit(1)
      }
    }
    .frame(maxWidth: .infinity, alignment: .leading)
  }
}

struct FinanceWidgetView: View {
  let entry: FinanceEntry
  let kind: FinanceWidgetKind
  @Environment(\.widgetFamily) private var family
  var body: some View {
    content
      .containerBackground(.background, for: .widget)
      .widgetURL(FinanceWidgetBackend.url(FinanceWidgetContent.route(entry, kind: kind)))
  }
  @ViewBuilder private var content: some View {
    switch family {
    case .accessoryInline: FinanceVerdictInline(entry: entry)
    case .accessoryCircular: FinanceVerdictCircular(entry: entry)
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
    .supportedFamilies([
      .systemSmall, .accessoryInline, .accessoryCircular, .accessoryRectangular,
    ])
  }
}

struct FinanceLeftToSpendWidget: Widget {
  var body: some WidgetConfiguration {
    StaticConfiguration(
      kind: "app.personal-os.mobile.finance-left-to-spend", provider: FinanceProvider()
    ) { FinanceWidgetView(entry: $0, kind: .leftToSpend) }
    .configurationDisplayName("Left to spend")
    .description("What's left in your flexible categories until payday. Never rent or bills.")
    .supportedFamilies([.systemSmall, .systemMedium])
  }
}

struct FinanceNextBillWidget: Widget {
  var body: some WidgetConfiguration {
    StaticConfiguration(
      kind: "app.personal-os.mobile.finance-next-bill", provider: FinanceProvider()
    ) { FinanceWidgetView(entry: $0, kind: .nextBill) }
    .configurationDisplayName("Next bill")
    .description("Your next bill and whether it's covered before payday.")
    .supportedFamilies([.systemSmall, .accessoryRectangular])
  }
}

struct FinanceGoalWidget: Widget {
  var body: some WidgetConfiguration {
    StaticConfiguration(kind: "app.personal-os.mobile.finance-goal", provider: FinanceProvider()) {
      FinanceWidgetView(entry: $0, kind: .goal)
    }
    .configurationDisplayName("Goal")
    .description("Progress on your top savings goal.")
    .supportedFamilies([.systemSmall])
  }
}
