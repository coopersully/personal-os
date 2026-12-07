import Foundation
import SwiftUI
import WidgetKit

// Finances on the desktop. Each widget answers one question, and the verdict is the largest
// thing on it: words first, amounts only in support. No charge lists, no charts, no red. An
// out-of-date answer always says "As of …"; "Can't tell" never shows an amount. Widgets only
// read: nothing here can move money.

/// Reads the Finances glance with the desktop app's signed-in session. Several Finance widgets
/// share one request through the identity-scoped App Group cache, and a failed request falls
/// back to the cached glance marked out of date.
enum FinanceGlanceSource {
  enum Failure: Error { case signedOut, financesOff, needsKeychain, unavailable }
  struct Result {
    var glance: FinanceGlance
    /// True when this glance came from the cache because the latest request failed.
    var fromCache: Bool
  }
  /// Widgets refreshing together within this window reuse one response.
  static let reuseFor: TimeInterval = 5 * 60

  static var cache: FinanceGlanceCache? { SharedSnapshotStore.container.map(FinanceGlanceCache.init) }

  /// The privacy gate: the host marks a snapshot `financesVisible` only when Finances is among
  /// the widget workspaces chosen in nohmi Desktop settings.
  static func gate() throws -> NativeSnapshot {
    guard let snapshot = SharedSnapshotStore.read() else {
      cache?.clear()
      throw Failure.signedOut
    }
    guard snapshot.financesVisible == true else {
      cache?.clear()
      throw Failure.financesOff
    }
    return snapshot
  }

  static func load(now: Date = Date()) async throws -> Result {
    let snapshot = try gate()
    let cached = cache?.read(identity: snapshot.identity)
    if let cached, abs(now.timeIntervalSince(cached.fetchedAt)) < reuseFor {
      return Result(glance: cached.glance, fromCache: false)
    }
    do {
      let origin = try canonicalOrigin(snapshot.serverUrl)
      guard let group = SessionKeychain.accessGroup, !group.isEmpty,
        let token = try SessionKeychain.getCurrent(origin)
      else { throw Failure.needsKeychain }
      let json = try await WidgetTransport(account: snapshot.accountId).request(
        origin: origin, path: "/v1/finances/glance", token: token)
      let glance = try FinanceGlance.decode(JSONSerialization.data(withJSONObject: json))
      // A sign-out, account switch or privacy change while the request ran must not publish it.
      guard let latest = SharedSnapshotStore.read(), latest.identity == snapshot.identity else {
        throw Failure.signedOut
      }
      guard latest.financesVisible == true else { throw Failure.financesOff }
      try? cache?.write(glance, identity: snapshot.identity, fetchedAt: now)
      return Result(glance: glance, fromCache: false)
    } catch Failure.signedOut {
      cache?.clear()
      throw Failure.signedOut
    } catch Failure.financesOff {
      cache?.clear()
      throw Failure.financesOff
    } catch {
      if SharedSnapshotStore.read()?.identity != snapshot.identity { throw Failure.signedOut }
      if let cached { return Result(glance: cached.glance, fromCache: true) }
      if case Failure.needsKeychain = error { throw error }
      throw Failure.unavailable
    }
  }
}

struct FinanceEntry: TimelineEntry {
  enum State: Equatable {
    case ready(FinanceGlance, fromCache: Bool)
    case signedOut
    case financesOff
    case needsKeychain
    case unavailable
  }
  let date: Date
  let state: State
}

struct FinanceProvider: TimelineProvider {
  static let refresh: TimeInterval = 30 * 60

  func placeholder(in context: Context) -> FinanceEntry {
    FinanceEntry(date: Date(), state: .ready(Self.sample(), fromCache: false))
  }
  func getSnapshot(in context: Context, completion: @escaping (FinanceEntry) -> Void) {
    if context.isPreview {
      completion(placeholder(in: context))
      return
    }
    Task { completion(await Self.entry(now: Date())) }
  }
  func getTimeline(in context: Context, completion: @escaping (Timeline<FinanceEntry>) -> Void) {
    Task {
      let first = await Self.entry(now: Date())
      let now = first.date
      var entries = [first]
      // Redraw when the glance crosses three hours old, so it gains "As of …" between fetches.
      if case .ready(let glance, false) = first.state, let computed = parseDate(glance.computedAt) {
        let staleAt = computed.addingTimeInterval(FinanceGlance.freshFor + 1)
        if staleAt > now && staleAt < now.addingTimeInterval(Self.refresh) {
          entries.append(FinanceEntry(date: staleAt, state: first.state))
        }
      }
      completion(Timeline(entries: entries, policy: .after(now.addingTimeInterval(Self.refresh))))
    }
  }
  static func entry(now: Date) async -> FinanceEntry {
    do {
      let result = try await FinanceGlanceSource.load(now: now)
      return FinanceEntry(date: now, state: .ready(result.glance, fromCache: result.fromCache))
    } catch FinanceGlanceSource.Failure.signedOut {
      return FinanceEntry(date: now, state: .signedOut)
    } catch FinanceGlanceSource.Failure.financesOff {
      return FinanceEntry(date: now, state: .financesOff)
    } catch FinanceGlanceSource.Failure.needsKeychain {
      return FinanceEntry(date: now, state: .needsKeychain)
    } catch {
      return FinanceEntry(date: now, state: .unavailable)
    }
  }
  /// Gallery preview only; WidgetKit redacts placeholders, and live entries never use it.
  static func sample(now: Date = Date()) -> FinanceGlance {
    var calendar = Calendar(identifier: .gregorian)
    calendar.timeZone = .current
    let friday = calendar.nextDate(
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
      ], computedAt: ISO8601DateFormatter().string(from: now))
  }
}

// MARK: - Views

enum FinanceWidgetKind { case verdict, leftToSpend }

enum FinanceRoutes {
  static let overview = "/finances"
  static let setup = "/finances/setup"
  static let budget = "/finances/plan"
  static let desktopSettings = "/settings?page=desktop"
}

/// One widget's layout, separate from WidgetKit's environment so it can be rendered and checked
/// outside a widget host.
struct FinanceWidgetContent: View {
  let entry: FinanceEntry
  let kind: FinanceWidgetKind
  let family: WidgetFamily

  var body: some View {
    VStack(alignment: .leading, spacing: 4) {
      Text(kind == .verdict ? "Finances" : "Left to spend")
        .font(.caption.weight(.semibold))
        .foregroundStyle(DesignTokens.Role.workspaceFinances)
        .lineLimit(1)
      switch entry.state {
      case .ready(let glance, let fromCache):
        ready(glance, outOfDate: glance.isOutOfDate(now: entry.date, fromCache: fromCache))
      case .signedOut:
        message("Sign in to nohmi", "Open nohmi to see how you\u{2019}re doing.")
      case .financesOff:
        message("Finances is off", "Turn on Finances in nohmi Desktop settings.")
      case .needsKeychain:
        message("Finish setup", "Open nohmi once so this widget can read Finances.")
      case .unavailable:
        message("Can\u{2019}t check right now", "Finances didn\u{2019}t answer. Open nohmi.")
      }
    }
    .frame(maxWidth: .infinity, maxHeight: .infinity, alignment: .topLeading)
  }

  /// The route the whole widget opens.
  var route: String {
    switch entry.state {
    case .ready(let glance, _) where glance.state == .notSetUp: return FinanceRoutes.setup
    case .financesOff: return FinanceRoutes.desktopSettings
    case .ready where kind == .leftToSpend: return FinanceRoutes.budget
    default: return FinanceRoutes.overview
    }
  }

  @ViewBuilder private func ready(_ glance: FinanceGlance, outOfDate: Bool) -> some View {
    let showAmount =
      kind == .leftToSpend && glance.state == .okay && glance.leftToSpend != nil
    if kind == .leftToSpend && family != .systemSmall && glance.state.showsAmounts {
      medium(glance)
    } else if showAmount, let left = glance.leftToSpend {
      amount(glance, left)
    } else {
      verdict(glance)
    }
    Spacer(minLength: 0)
    if outOfDate && glance.state != .notSetUp {
      Text(FinanceGlanceText.asOf(glance, now: entry.date))
        .font(.caption2).foregroundStyle(.secondary).lineLimit(1)
    }
  }

  private func verdict(_ glance: FinanceGlance) -> some View {
    VStack(alignment: .leading, spacing: 4) {
      Text(glance.state.headline)
        .font(.title2.weight(.bold)).foregroundStyle(DesignTokens.Role.foreground)
        .lineLimit(2).minimumScaleFactor(0.8)
      if let line = FinanceGlanceText.line(glance, now: entry.date) {
        // The reason can name an amount or a bill: redact it on a locked or shared screen.
        Text(line).font(.callout).foregroundStyle(.secondary).lineLimit(3).privacySensitive()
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
      .foregroundStyle(DesignTokens.Role.foreground)
      .lineLimit(1).minimumScaleFactor(0.6)
      .privacySensitive()
      if let until = FinanceGlanceText.untilPhrase(left, now: entry.date) {
        Text(left.amountCents < 0 ? until : "left \(until)")
          .font(.callout).foregroundStyle(.secondary).lineLimit(2)
      }
    }.accessibilityElement(children: .combine)
  }

  private func medium(_ glance: FinanceGlance) -> some View {
    VStack(alignment: .leading, spacing: 8) {
      VStack(alignment: .leading, spacing: 1) {
        Text(glance.state.headline)
          .font(.title3.weight(.bold)).foregroundStyle(DesignTokens.Role.foreground).lineLimit(1)
        if let line = glance.state == .okay
          ? FinanceGlanceText.leftToSpendLine(glance, now: entry.date)
            ?? FinanceGlanceText.line(glance, now: entry.date)
          : FinanceGlanceText.line(glance, now: entry.date)
        {
          Text(line).font(.callout).foregroundStyle(.secondary).lineLimit(1)
            .minimumScaleFactor(0.85).privacySensitive()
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

  private func message(_ title: String, _ detail: String) -> some View {
    VStack(alignment: .leading, spacing: 4) {
      Text(title).font(.headline).foregroundStyle(DesignTokens.Role.foreground).lineLimit(2)
      Text(detail).font(.callout).foregroundStyle(.secondary).lineLimit(3)
      Spacer(minLength: 0)
    }.accessibilityElement(children: .combine)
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
          .layoutPriority(1).privacySensitive()
      }
      GeometryReader { proxy in
        ZStack(alignment: .leading) {
          Capsule().fill(DesignTokens.Role.separator)
          Capsule()
            .fill(
              category.isOver
                ? DesignTokens.Role.foregroundSecondary : DesignTokens.Role.workspaceFinances
            )
            .frame(width: max(0, proxy.size.width * category.spentFraction))
        }
      }.frame(height: 3).accessibilityHidden(true)
    }
    .accessibilityElement(children: .combine)
  }
}

struct FinanceWidgetView: View {
  let entry: FinanceEntry
  let kind: FinanceWidgetKind
  @Environment(\.widgetFamily) private var family
  var body: some View {
    let content = FinanceWidgetContent(entry: entry, kind: kind, family: family)
    content
      .containerBackground(.background, for: .widget)
      .widgetURL(widgetRoute(content.route))
  }
}

struct FinanceVerdictWidget: Widget {
  var body: some WidgetConfiguration {
    StaticConfiguration(kind: "app.personal-os.desktop.finance-verdict", provider: FinanceProvider()) {
      FinanceWidgetView(entry: $0, kind: .verdict)
    }
    .configurationDisplayName("Am I okay?")
    .description("Your Finances verdict in one line. Turn on Finances in nohmi Desktop settings.")
    .supportedFamilies([.systemSmall])
  }
}

struct FinanceLeftToSpendWidget: Widget {
  var body: some WidgetConfiguration {
    StaticConfiguration(
      kind: "app.personal-os.desktop.finance-left-to-spend", provider: FinanceProvider()
    ) { FinanceWidgetView(entry: $0, kind: .leftToSpend) }
    .configurationDisplayName("Left to spend")
    .description("What's left in your flexible categories until payday. Never rent or bills.")
    .supportedFamilies([.systemSmall, .systemMedium])
  }
}
