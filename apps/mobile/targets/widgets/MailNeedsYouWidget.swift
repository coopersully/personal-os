import AppIntents
import SwiftUI
import WidgetKit

// "Needs you" on the iPhone: who needs a reply, by name, longest first. No unread count and no red
// badge; an empty widget is the success state. Home Screen rows open their own conversation. Lock
// Screen widgets show names only unless the person turns subjects on.

struct MailAccountEntity: AppEntity {
  static var typeDisplayRepresentation: TypeDisplayRepresentation = "Mail account"
  static var defaultQuery = MailAccountQuery()
  var id: String
  var label: String
  var email: String?
  var displayRepresentation: DisplayRepresentation {
    DisplayRepresentation(title: "\(label)", subtitle: email.map { "\($0)" })
  }
}

struct MailAccountQuery: EntityQuery {
  func entities(for identifiers: [String]) async throws -> [MailAccountEntity] {
    let known = (try? await suggestedEntities()) ?? []
    // Keep a chosen account while offline; the widget filters by its ID either way.
    return identifiers.map { id in
      known.first { $0.id == id } ?? MailAccountEntity(id: id, label: "Mail account", email: nil)
    }
  }
  func suggestedEntities() async throws -> [MailAccountEntity] {
    let result = try await MailGlanceLoader.load(accountIds: [])
    return result.glance.accounts.map { MailAccountEntity(id: $0.id, label: $0.label, email: $0.email) }
  }
}

struct MailNeedsYouConfiguration: WidgetConfigurationIntent {
  static var title: LocalizedStringResource = "Needs you"
  static var description = IntentDescription("Who needs a reply, by name.")
  @Parameter(title: "Accounts")
  var accounts: [MailAccountEntity]?
  @Parameter(title: "Show subjects on the Lock Screen", default: false)
  var showSubjectsOnLockScreen: Bool
  var accountIds: [String] { (accounts ?? []).map(\.id) }
}

struct MailNeedsYouEntry: TimelineEntry {
  enum State {
    case ready(MailGlance, stale: Bool)
    case signedOut
    case locked
    case unavailable
  }
  let date: Date
  let state: State
  var showSubjectsOnLockScreen = false
}

struct MailNeedsYouProvider: AppIntentTimelineProvider {
  func placeholder(in context: Context) -> MailNeedsYouEntry {
    MailNeedsYouEntry(date: Date(), state: .ready(.sample, stale: false))
  }
  func snapshot(for configuration: MailNeedsYouConfiguration, in context: Context) async
    -> MailNeedsYouEntry
  {
    context.isPreview ? placeholder(in: context) : await entry(configuration)
  }
  func timeline(for configuration: MailNeedsYouConfiguration, in context: Context) async
    -> Timeline<MailNeedsYouEntry>
  {
    let first = await entry(configuration)
    // "How long" keeps counting between requests; WidgetKit decides the actual refresh budget.
    let entries = [0, 5, 10].map { minutes in
      MailNeedsYouEntry(
        date: first.date.addingTimeInterval(Double(minutes) * 60), state: first.state,
        showSubjectsOnLockScreen: first.showSubjectsOnLockScreen)
    }
    return Timeline(entries: entries, policy: .after(first.date.addingTimeInterval(15 * 60)))
  }
  private func entry(_ configuration: MailNeedsYouConfiguration) async -> MailNeedsYouEntry {
    let state: MailNeedsYouEntry.State
    do {
      let result = try await MailGlanceLoader.load(accountIds: configuration.accountIds)
      state = .ready(result.glance, stale: result.stale)
    } catch MailGlanceLoader.Failure.signedOut {
      state = .signedOut
    } catch MailGlanceLoader.Failure.locked {
      state = .locked
    } catch {
      state = .unavailable
    }
    return MailNeedsYouEntry(
      date: Date(), state: state,
      showSubjectsOnLockScreen: configuration.showSubjectsOnLockScreen)
  }
}

private let mailAccent = Color("MailAccent")

private func waited(_ row: MailGlanceNeedsReply, _ now: Date) -> some View {
  Text(MailGlanceText.waited(row.waitingSince, now: now))
    .font(.caption.monospacedDigit()).foregroundStyle(.secondary)
}

struct MailNeedsYouView: View {
  let entry: MailNeedsYouEntry
  @Environment(\.widgetFamily) private var family
  var body: some View {
    content.containerBackground(.background, for: .widget).widgetURL(mailInboxURL)
  }
  @ViewBuilder private var content: some View {
    switch family {
    case .accessoryInline: MailNeedsYouInline(entry: entry)
    case .accessoryRectangular: MailNeedsYouRectangular(entry: entry)
    case .accessoryCircular: MailNeedsYouCircular(entry: entry)
    default: MailNeedsYouHome(entry: entry, family: family)
    }
  }
}

/// Messages for every state but a ready glance, shortest first for the Lock Screen.
private func message(_ state: MailNeedsYouEntry.State) -> String? {
  switch state {
  case .ready: return nil
  case .signedOut: return "Open nohmi to sign in"
  case .locked: return "Unlock to check Mail"
  case .unavailable: return "Mail isn't available right now"
  }
}

struct MailNeedsYouHome: View {
  let entry: MailNeedsYouEntry
  let family: WidgetFamily
  private var limit: Int { family == .systemSmall ? 2 : family == .systemMedium ? 3 : 6 }
  var body: some View {
    VStack(alignment: .leading, spacing: family == .systemLarge ? 8 : 5) {
      Text("Needs you").font(.headline).foregroundStyle(mailAccent)
      switch entry.state {
      case .ready(let glance, let stale):
        if glance.needsReply.isEmpty {
          Spacer(minLength: 0)
          Text(glance.checkedAt == nil ? "Mail is still checking." : "Nothing needs you.")
            .font(.title3.weight(.semibold))
          Spacer(minLength: 0)
        } else {
          ForEach(glance.needsReply.prefix(limit)) { row in
            Link(destination: mailThreadURL(row.threadId)) { homeRow(row) }
          }
          if family == .systemLarge, glance.counts.needReply > limit {
            Text("and \(glance.counts.needReply - limit) more").font(.caption)
              .foregroundStyle(.secondary)
          }
          Spacer(minLength: 0)
        }
        footer(glance, stale: stale)
      default:
        Spacer(minLength: 0)
        Text(message(entry.state) ?? "").font(.callout).foregroundStyle(.secondary)
        Spacer(minLength: 0)
      }
    }
    .frame(maxWidth: .infinity, alignment: .leading)
  }
  @ViewBuilder private func homeRow(_ row: MailGlanceNeedsReply) -> some View {
    HStack(alignment: .firstTextBaseline, spacing: 6) {
      VStack(alignment: .leading, spacing: 1) {
        Text(row.from.display).font(.subheadline.weight(.semibold)).lineLimit(1)
        Text(row.subject).font(.caption).foregroundStyle(.secondary).lineLimit(1)
        if family == .systemLarge, let reason = row.reason {
          Text(reason).font(.caption2).foregroundStyle(.secondary).lineLimit(1)
        }
      }
      Spacer(minLength: 4)
      VStack(alignment: .trailing, spacing: 1) {
        waited(row, entry.date)
        if family == .systemLarge, row.draftReady {
          Text("Draft ready").font(.caption2).foregroundStyle(.secondary)
        }
      }
    }
    .accessibilityElement(children: .combine)
  }
  @ViewBuilder private func footer(_ glance: MailGlance, stale: Bool) -> some View {
    let line =
      family == .systemSmall
      ? (MailGlanceText.checked(glance.checkedAt) ?? "") : MailGlanceText.footer(glance)
    Text(stale ? [line, "May be outdated"].filter { !$0.isEmpty }.joined(separator: " · ") : line)
      .font(.caption2).foregroundStyle(.secondary).lineLimit(1)
  }
}

/// One line above the clock: names only.
struct MailNeedsYouInline: View {
  let entry: MailNeedsYouEntry
  var body: some View {
    switch entry.state {
    case .ready(let glance, let stale):
      if glance.needsReply.isEmpty {
        Text(MailGlanceText.lockScreenEmpty(glance, stale: stale))
      } else {
        Text(glance.needsReply.prefix(2).map(\.from.display).joined(separator: ", "))
          .privacySensitive()
      }
    default:
      Text(message(entry.state) ?? "")
    }
  }
}

struct MailNeedsYouRectangular: View {
  let entry: MailNeedsYouEntry
  var body: some View {
    VStack(alignment: .leading, spacing: 1) {
      Text("Needs you").font(.headline).widgetAccentable()
      switch entry.state {
      case .ready(let glance, let stale):
        if glance.needsReply.isEmpty {
          Text(MailGlanceText.lockScreenEmpty(glance, stale: stale))
            .font(.caption)
        } else {
          ForEach(glance.needsReply.prefix(2)) { row in
            HStack(spacing: 4) {
              Text(
                entry.showSubjectsOnLockScreen
                  ? "\(row.from.display) · \(row.subject)" : row.from.display
              )
              .lineLimit(1).privacySensitive()
              Spacer(minLength: 2)
              Text(MailGlanceText.waited(row.waitingSince, now: entry.date))
                .monospacedDigit()
            }
            .font(.caption)
          }
        }
      default:
        Text(message(entry.state) ?? "").font(.caption)
      }
    }
    .frame(maxWidth: .infinity, alignment: .leading)
  }
}

/// The longest-waiting person's initials and how long; a check mark when nothing needs you.
struct MailNeedsYouCircular: View {
  let entry: MailNeedsYouEntry
  var body: some View {
    ZStack {
      AccessoryWidgetBackground()
      switch entry.state {
      case .ready(let glance, let stale):
        if let first = glance.needsReply.first {
          VStack(spacing: 0) {
            Text(initials(first.from.display)).font(.headline).privacySensitive()
            Text(MailGlanceText.waited(first.waitingSince, now: entry.date))
              .font(.caption2.monospacedDigit())
          }
          .accessibilityLabel("\(first.from.display) needs you")
        } else {
          // A check mark only for a fresh all clear; an old one cannot vouch for now.
          Image(
            systemName: glance.checkedAt == nil ? "ellipsis" : stale ? "clock" : "checkmark"
          )
          .font(.title3.weight(.semibold))
          .accessibilityLabel(MailGlanceText.lockScreenEmpty(glance, stale: stale))
        }
      default:
        Image(systemName: "envelope").accessibilityLabel(message(entry.state) ?? "")
      }
    }
  }
  private func initials(_ name: String) -> String {
    let parts = name.split(separator: " ").prefix(2)
    let letters = parts.compactMap(\.first).map(String.init).joined()
    return letters.isEmpty ? String(name.prefix(1)).uppercased() : letters.uppercased()
  }
}

struct MailNeedsYouWidget: Widget {
  let kind = "app.personal-os.mobile.mail-needs-you"
  var body: some WidgetConfiguration {
    AppIntentConfiguration(
      kind: kind, intent: MailNeedsYouConfiguration.self, provider: MailNeedsYouProvider()
    ) { entry in
      MailNeedsYouView(entry: entry)
    }
    .configurationDisplayName("Needs you")
    .description("Who needs a reply, by name. Nothing here means nothing needs you.")
    .supportedFamilies([
      .systemSmall, .systemMedium, .systemLarge, .accessoryInline, .accessoryRectangular,
      .accessoryCircular,
    ])
  }
}

@main
struct NohmiWidgets: WidgetBundle {
  var body: some Widget {
    MailNeedsYouWidget()
    MailNewSenderWidget()
    MailWaitingOnWidget()
    CalendarNextWidget()
    CalendarNowWidget()
  }
}

extension MailGlance {
  /// The widget gallery's preview; never shown as real mail.
  static var sample: MailGlance {
    let now = Date()
    func ago(_ hours: Double) -> String {
      ISO8601DateFormatter().string(from: now.addingTimeInterval(-hours * 3600))
    }
    func row(_ name: String, _ subject: String, _ hours: Double) -> MailGlanceNeedsReply {
      MailGlanceNeedsReply(
        threadId: UUID().uuidString, accountId: "sample",
        from: MailGlancePerson(name: name, address: ""), subject: subject,
        waitingSince: ago(hours), reason: nil, draftReady: false)
    }
    return MailGlance(
      version: 1, accounts: [],
      needsReply: [
        row("Grant Lee", "Saturday plans", 48), row("Kim Park", "Budget review", 24),
        row("Mom", "Thanksgiving photos", 3),
      ],
      waitingOn: [], nextNewSender: nil,
      counts: MailGlanceCounts(needReply: 3, waiting: 2, newSenders: 0, handledToday: 45),
      checkedAt: ago(0.2), generatedAt: ago(0))
  }
}
