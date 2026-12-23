import SwiftUI
import WidgetKit

// The Finances widgets, shared by the Mac widget bundle and the iPhone widget extension
// (apps/mobile/targets/widgets links this file). Each widget answers one question, words first and
// amounts in support. No charge lists, no charts, no red. An out-of-date answer always says
// "As of …"; "Can't tell" never shows what's left. Widgets only read: nothing here can move money.
// Each platform supplies `FinanceWidgetBackend`: how it reads the glance, its colors and links.

enum FinanceWidgetKind { case verdict, leftToSpend, nextBill, goal }

/// Where a Finances widget opens; each platform maps these to its own links.
enum FinanceWidgetRoute { case overview, setup, budget, bills, settings }

struct FinanceEntry: TimelineEntry {
  struct Message: Equatable {
    var title: String
    var detail: String
    var route = FinanceWidgetRoute.overview
  }
  enum State: Equatable {
    case ready(FinanceGlance, fromCache: Bool)
    case message(Message)
  }
  let date: Date
  let display: State
  var timeZone: TimeZone = .current
  /// Who the glance was read for. Only gallery previews render a ready entry without one.
  var identity: String? = nil
  /// A queued entry is checked again when it is drawn, so a sign-out or opt-out since then wins.
  var state: State { FinanceWidgetBackend.current(self) }
  static let signedOut = Message(
    title: "Sign in to nohmi", detail: "Open nohmi to see how you\u{2019}re doing.")
  static let unavailable = Message(
    title: "Can\u{2019}t check right now", detail: "Finances didn\u{2019}t answer. Open nohmi.")
}

struct FinanceProvider: TimelineProvider {
  static let refresh: TimeInterval = 30 * 60

  func placeholder(in context: Context) -> FinanceEntry {
    FinanceEntry(date: Date(), display: .ready(Self.sample(), fromCache: false))
  }
  func getSnapshot(in context: Context, completion: @escaping (FinanceEntry) -> Void) {
    if context.isPreview {
      completion(placeholder(in: context))
      return
    }
    Task { completion(await FinanceWidgetBackend.entry(now: Date())) }
  }
  func getTimeline(in context: Context, completion: @escaping (Timeline<FinanceEntry>) -> Void) {
    Task {
      let first = await FinanceWidgetBackend.entry(now: Date())
      let now = first.date
      var entries = [first]
      // Redraw when the glance crosses three hours old, so it gains "As of …" between fetches.
      if case .ready(let glance, false) = first.display, let computed = parseDate(glance.computedAt)
      {
        let staleAt = computed.addingTimeInterval(FinanceGlance.freshFor + 1)
        if staleAt > now && staleAt < now.addingTimeInterval(Self.refresh) {
          entries.append(
            FinanceEntry(
              date: staleAt, display: first.display, timeZone: first.timeZone,
              identity: first.identity))
        }
      }
      completion(Timeline(entries: entries, policy: .after(now.addingTimeInterval(Self.refresh))))
    }
  }
  /// Gallery preview only; WidgetKit redacts placeholders, and live entries never use it.
  static func sample(now: Date = Date()) -> FinanceGlance {
    var calendar = Calendar(identifier: .gregorian)
    calendar.timeZone = .current
    let friday =
      calendar.nextDate(
        after: now, matching: DateComponents(weekday: 6), matchingPolicy: .nextTime) ?? now
    let f = DateFormatter()
    f.calendar = calendar
    f.dateFormat = "yyyy-MM-dd"
    return FinanceGlance(
      state: .okay, reason: nil, currencyCode: "USD",
      leftToSpend: FinanceLeftToSpend(amountCents: 31_000, untilDate: f.string(from: friday)),
      categories: [
        FinanceGlanceCategory(
          categoryId: "groceries", name: "Groceries", budgetCents: 40_000, spentCents: 28_000,
          leftCents: 12_000),
        FinanceGlanceCategory(
          categoryId: "dining", name: "Dining out", budgetCents: 15_000, spentCents: 9_000,
          leftCents: 6_000),
      ],
      nextBill: FinanceNextBill(
        name: "Internet", amountCents: 6_500, dueDate: f.string(from: friday),
        coveredBeforePayday: true),
      goal: FinanceGlanceGoal(
        goalId: "trip", name: "Summer trip", savedCents: 125_000, targetCents: 300_000,
        targetDate: nil),
      computedAt: ISO8601DateFormatter().string(from: now))
  }
}

/// One widget's layout, separate from WidgetKit's environment so it can be rendered and checked
/// outside a widget host.
struct FinanceWidgetContent: View {
  let entry: FinanceEntry
  let kind: FinanceWidgetKind
  let family: WidgetFamily
  private var hides: Bool { FinanceWidgetBackend.hidesAmountsWhenLocked }

  private var title: String {
    switch kind {
    case .verdict: return "Finances"
    case .leftToSpend: return "Left to spend"
    case .nextBill: return "Next bill"
    case .goal: return "Goal"
    }
  }

  var body: some View {
    VStack(alignment: .leading, spacing: 4) {
      Text(title)
        .font(.caption.weight(.semibold))
        .foregroundStyle(FinanceWidgetBackend.accent)
        .lineLimit(1)
      switch entry.state {
      case .ready(let glance, let fromCache):
        ready(glance, outOfDate: glance.isOutOfDate(now: entry.date, fromCache: fromCache))
      case .message(let message):
        note(message.title, message.detail)
      }
    }
    .frame(maxWidth: .infinity, maxHeight: .infinity, alignment: .topLeading)
  }

  /// The route the whole widget opens.
  static func route(_ entry: FinanceEntry, kind: FinanceWidgetKind) -> FinanceWidgetRoute {
    switch entry.state {
    case .message(let message): return message.route
    case .ready(let glance, _) where glance.state == .notSetUp: return .setup
    case .ready:
      switch kind {
      case .verdict: return .overview
      case .leftToSpend, .goal: return .budget
      case .nextBill: return .bills
      }
    }
  }

  @ViewBuilder private func ready(_ glance: FinanceGlance, outOfDate: Bool) -> some View {
    if glance.state == .notSetUp {
      verdict(glance)
    } else {
      switch kind {
      case .verdict: verdict(glance)
      case .leftToSpend: leftToSpend(glance)
      case .nextBill: nextBill(glance)
      case .goal: goal(glance)
      }
    }
    Spacer(minLength: 0)
    if outOfDate && glance.state != .notSetUp {
      Text(FinanceGlanceText.asOf(glance, now: entry.date, timeZone: entry.timeZone))
        .font(.caption2).foregroundStyle(.secondary).lineLimit(1)
    }
  }

  @ViewBuilder private func leftToSpend(_ glance: FinanceGlance) -> some View {
    if family != .systemSmall && glance.state.showsAmounts {
      medium(glance)
    } else if glance.state == .okay, let left = glance.leftToSpend {
      amount(glance, left)
    } else {
      verdict(glance)
    }
  }

  private func verdict(_ glance: FinanceGlance) -> some View {
    VStack(alignment: .leading, spacing: 4) {
      Text(glance.state.headline)
        .font(.title2.weight(.bold)).foregroundStyle(FinanceWidgetBackend.foreground)
        .lineLimit(2).minimumScaleFactor(0.8)
      if let line = FinanceGlanceText.line(glance, now: entry.date, timeZone: entry.timeZone) {
        // The reason can name an amount or a bill: redact it on a locked or shared screen.
        Text(line).font(.callout).foregroundStyle(.secondary).lineLimit(3).privacySensitive(hides)
      }
    }.accessibilityElement(children: .combine)
  }

  private func amount(_ glance: FinanceGlance, _ left: FinanceLeftToSpend) -> some View {
    VStack(alignment: .leading, spacing: 2) {
      Text(
        left.amountCents < 0
          ? FinanceMoney.leftOrOver(cents: left.amountCents, currencyCode: glance.currencyCode)
          : FinanceMoney.format(cents: left.amountCents, currencyCode: glance.currencyCode)
      )
      .font(.largeTitle.weight(.bold).monospacedDigit())
      .foregroundStyle(FinanceWidgetBackend.foreground)
      .lineLimit(1).minimumScaleFactor(0.6)
      .privacySensitive(hides)
      if let until = FinanceGlanceText.untilPhrase(left, now: entry.date, timeZone: entry.timeZone)
      {
        Text(left.amountCents < 0 ? until : "left \(until)")
          .font(.callout).foregroundStyle(.secondary).lineLimit(2)
      }
    }.accessibilityElement(children: .combine)
  }

  private func medium(_ glance: FinanceGlance) -> some View {
    VStack(alignment: .leading, spacing: 8) {
      VStack(alignment: .leading, spacing: 1) {
        Text(glance.state.headline)
          .font(.title3.weight(.bold)).foregroundStyle(FinanceWidgetBackend.foreground).lineLimit(1)
        if let line = glance.state == .okay
          ? FinanceGlanceText.leftToSpendLine(glance, now: entry.date, timeZone: entry.timeZone)
            ?? FinanceGlanceText.line(glance, now: entry.date, timeZone: entry.timeZone)
          : FinanceGlanceText.line(glance, now: entry.date, timeZone: entry.timeZone)
        {
          Text(line).font(.callout).foregroundStyle(.secondary).lineLimit(1)
            .minimumScaleFactor(0.85).privacySensitive(hides)
        }
      }.accessibilityElement(children: .combine)
      if !glance.categories.isEmpty {
        LazyVGrid(
          columns: [GridItem(.flexible(), spacing: 14), GridItem(.flexible(), spacing: 14)],
          alignment: .leading, spacing: 8
        ) {
          ForEach(glance.categories.prefix(4)) {
            FinanceCategoryCell(category: $0, currencyCode: glance.currencyCode)
          }
        }
      }
    }
  }

  private func note(_ title: String, _ detail: String) -> some View {
    VStack(alignment: .leading, spacing: 4) {
      Text(title).font(.headline).foregroundStyle(FinanceWidgetBackend.foreground).lineLimit(2)
      Text(detail).font(.callout).foregroundStyle(.secondary).lineLimit(3)
      Spacer(minLength: 0)
    }.accessibilityElement(children: .combine)
  }

  @ViewBuilder private func nextBill(_ glance: FinanceGlance) -> some View {
    if let bill = glance.nextBill {
      VStack(alignment: .leading, spacing: 2) {
        Text(bill.name)
          .font(.title3.weight(.bold)).foregroundStyle(FinanceWidgetBackend.foreground)
          .lineLimit(2).minimumScaleFactor(0.8).privacySensitive(hides)
        Text(
          FinanceMoney.format(
            cents: bill.amountCents, currencyCode: bill.currencyCode ?? glance.currencyCode)
        )
        .font(.callout.monospacedDigit()).lineLimit(1).privacySensitive(hides)
        if let due = FinanceGlanceText.due(bill, now: entry.date, timeZone: entry.timeZone) {
          Text(due).font(.callout).foregroundStyle(.secondary).lineLimit(1)
        }
        if let coverage = FinanceGlanceText.coverage(bill) {
          Text(coverage).font(.caption).foregroundStyle(.secondary).lineLimit(2)
        }
      }.accessibilityElement(children: .combine)
    } else {
      note("No bill coming up", "Bills you confirm in Finances show here.")
    }
  }

  @ViewBuilder private func goal(_ glance: FinanceGlance) -> some View {
    if let goal = glance.goal {
      VStack(alignment: .leading, spacing: 5) {
        Text(goal.name)
          .font(.title3.weight(.bold)).foregroundStyle(FinanceWidgetBackend.foreground)
          .lineLimit(2).minimumScaleFactor(0.8).privacySensitive(hides)
        if let progress = FinanceGlanceText.goalProgress(goal, currencyCode: glance.currencyCode) {
          Text(progress).font(.callout.monospacedDigit()).lineLimit(1).minimumScaleFactor(0.8)
            .privacySensitive(hides)
        }
        if let fraction = goal.savedFraction {
          FinanceProgressBar(fraction: fraction, muted: false).privacySensitive(hides)
        }
        if let date = FinanceGlanceText.goalDate(goal) {
          Text(date).font(.caption).foregroundStyle(.secondary).lineLimit(1)
        }
      }.accessibilityElement(children: .combine)
    } else {
      note("No goal yet", "Add a savings goal in Finances to follow it here.")
    }
  }
}

/// A flexible category: its name, what's left (or "$12 over"), and a thin bar. Never red: an
/// overspent bar turns neutral and the words carry the news.
struct FinanceCategoryCell: View {
  let category: FinanceGlanceCategory
  let currencyCode: String?
  var body: some View {
    VStack(alignment: .leading, spacing: 3) {
      HStack(alignment: .firstTextBaseline, spacing: 4) {
        Text(category.name).font(.caption.weight(.medium)).lineLimit(1)
        Spacer(minLength: 2)
        Text(FinanceMoney.leftOrOver(cents: category.leftCents, currencyCode: currencyCode))
          .font(.caption.monospacedDigit()).foregroundStyle(.secondary).lineLimit(1)
          .layoutPriority(1).privacySensitive(FinanceWidgetBackend.hidesAmountsWhenLocked)
      }
      FinanceProgressBar(fraction: category.spentFraction, muted: category.isOver)
        .privacySensitive(FinanceWidgetBackend.hidesAmountsWhenLocked)
    }
    .accessibilityElement(children: .combine)
  }
}

/// A thin bar that only supports the words beside it.
struct FinanceProgressBar: View {
  let fraction: Double
  let muted: Bool
  var body: some View {
    GeometryReader { proxy in
      ZStack(alignment: .leading) {
        Capsule().fill(FinanceWidgetBackend.track)
        Capsule()
          .fill(muted ? FinanceWidgetBackend.secondary : FinanceWidgetBackend.accent)
          .frame(width: max(0, proxy.size.width * fraction))
      }
    }.frame(height: 3).accessibilityHidden(true)
  }
}
