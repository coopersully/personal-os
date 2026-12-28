import SwiftUI
import WidgetKit

// The Finances widgets, shared by the Mac widget bundle and the iPhone widget extension
// (apps/mobile/targets/widgets links this file). Each widget answers one question: one sentence, and
// one drawing made of the same numbers. No charge lists, no red. An out-of-date answer always says
// "As of …"; "Can't tell" never shows what's left. Widgets only read: nothing here can move money.
// Each platform supplies `FinanceWidgetBackend`: how it reads the glance, its colors and links.

enum FinanceWidgetKind { case verdict, leftToSpend, nextBill, goal }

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
    let f = DateFormatter()
    f.calendar = calendar
    f.dateFormat = "yyyy-MM-dd"
    func day(_ days: Int) -> String {
      f.string(from: calendar.date(byAdding: .day, value: days, to: now) ?? now)
    }
    return FinanceGlance(
      state: .okay, reason: nil, currencyCode: "USD",
      leftToSpend: FinanceLeftToSpend(amountCents: 31_000, untilDate: day(9)),
      categories: [
        FinanceGlanceCategory(
          categoryId: "groceries", name: "Groceries", budgetCents: 40_000, spentCents: 28_000,
          leftCents: 12_000),
        FinanceGlanceCategory(
          categoryId: "dining", name: "Dining out", budgetCents: 15_000, spentCents: 9_000,
          leftCents: 6_000),
        FinanceGlanceCategory(
          categoryId: "fun", name: "Fun", budgetCents: 15_000, spentCents: 5_400,
          leftCents: 9_600),
      ],
      nextBill: FinanceNextBill(
        name: "Internet", amountCents: 6_500, dueDate: day(2), coveredBeforePayday: true),
      billsToPayday: [
        FinanceBillsDay(dueDate: day(2), amountCents: 6_500),
        FinanceBillsDay(dueDate: day(5), amountCents: 12_000),
      ],
      goal: FinanceGlanceGoal(
        goalId: "trip", name: "Summer trip", savedCents: 125_000, targetCents: 300_000,
        targetDate: nil),
      computedAt: ISO8601DateFormatter().string(from: now))
  }
}

/// One widget's layout, separate from the provider so it can be rendered and checked outside a
/// widget host. What it says and draws is decided in FinanceStory (WidgetStory.swift).
struct FinanceWidgetContent: View {
  let entry: FinanceEntry
  let kind: FinanceWidgetKind
  let family: WidgetFamily
  @Environment(\.redactionReasons) private var redaction

  var body: some View {
    let story = story
    if kind == .verdict, family.isTall {
      let facts = facts
      WidgetBoard(story: story, family: family, count: facts.count) { frame, height in
        ForEach(facts) { fact in
          Link(destination: FinanceWidgetBackend.url(fact.route)) {
            WidgetRow(
              title: fact.title, detail: fact.detail,
              titleIsPrivate: FinanceWidgetBackend.hidesAmountsWhenLocked,
              detailIsPrivate: FinanceWidgetBackend.hidesAmountsWhenLocked, plain: frame.plain
            ) {
              WidgetDot(color: Color(art: fact.color), plain: frame.plain)
            } trailing: {
              EmptyView()
            }
          }
          .frame(height: height)
          .accessibilityElement(children: .combine)
        }
      }
    } else {
      WidgetPicture(story: story, family: family, wordsWidth: wordsWidth(story))
    }
  }

  /// Beside the tanks, the words keep to the left.
  private func wordsWidth(_ story: WidgetStory) -> Double? {
    guard kind == .leftToSpend, story.caption != nil else { return nil }
    return family == .systemMedium ? 134 : family == .systemExtraLarge ? 260 : nil
  }

  /// What is behind the verdict. An answer that isn't in is left out.
  private var facts: [FinanceStory.Fact] {
    guard case .ready(let glance, _) = entry.state else { return [] }
    return finance(glance).facts
  }

  private func finance(_ glance: FinanceGlance) -> FinanceStory {
    guard case .ready(_, let fromCache) = entry.state else {
      return FinanceStory(glance: glance, now: entry.date)
    }
    return FinanceStory(
      glance: glance, now: entry.date, timeZone: entry.timeZone,
      outOfDate: glance.isOutOfDate(now: entry.date, fromCache: fromCache),
      hidden: redaction.contains(.privacy) && FinanceWidgetBackend.hidesAmountsWhenLocked)
  }

  private var story: WidgetStory {
    switch entry.state {
    case .message(let message): return .message(message.title, message.detail)
    case .ready(let glance, _):
      let finance = finance(glance)
      var story: WidgetStory
      switch kind {
      case .verdict: story = finance.verdict()
      case .leftToSpend: story = finance.leftToSpend(
          medium: family != .systemSmall,
          tanks: family == .systemLarge
            ? .below : .beside(from: family == .systemExtraLarge ? 270 : 132))
      case .nextBill: story = finance.nextBill()
      case .goal: story = finance.goal()
      }
      if !FinanceWidgetBackend.hidesAmountsWhenLocked {
        (story.titleIsPrivate, story.detailIsPrivate) = (false, false)
      }
      return story
    }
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
}
