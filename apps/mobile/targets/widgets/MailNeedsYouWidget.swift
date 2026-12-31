import AppIntents
import SwiftUI
import WidgetKit

// "Needs you" on the iPhone: who needs a reply, by name, longest first. No unread count and no red
// badge; an empty widget is the success state. Home Screen rows open their own conversation. Lock
// Screen widgets show names only unless the person turns subjects on.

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

struct MailNeedsYouView: View {
  let entry: MailNeedsYouEntry
  @Environment(\.widgetFamily) private var family
  private var state: MailWidgetState {
    switch entry.state {
    case .ready(let glance, let stale): return .ready(glance, stale: stale)
    case .signedOut: return .signedOut
    case .locked, .unavailable: return .message(message(entry.state) ?? "")
    }
  }
  var body: some View {
    switch family {
    case .accessoryInline: MailNeedsYouInline(entry: entry).widgetURL(mailInboxURL)
    case .accessoryRectangular: MailNeedsYouRectangular(entry: entry).widgetURL(mailInboxURL)
    case .accessoryCircular: MailNeedsYouCircular(entry: entry).widgetURL(mailInboxURL)
    default:
      MailNeedsYouContent(state: state, now: entry.date, family: family)
        .widgetURL(MailNeedsYouContent.url(state, family: family))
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

/// Who has waited longest and everyone's initials.
struct MailNeedsYouRectangular: View {
  let entry: MailNeedsYouEntry
  @Environment(\.redactionReasons) private var redaction
  var body: some View {
    switch entry.state {
    case .ready(let glance, let stale):
      if let first = glance.needsReply.first {
        let hidden = redaction.contains(.privacy)
        let since = MailStory.since(first.waitingSince, now: entry.date).map { "since \($0)" }
        let said =
          entry.showSubjectsOnLockScreen && !first.subject.isEmpty
          ? "\(first.from.display): \(first.subject)"
          : [first.from.display, since].compactMap { $0 }.joined(separator: ", ")
        WidgetLockRectangle(
          title: hidden ? "Mail" : count(glance), detail: hidden ? "Unlock to see who" : said,
          note: stale ? "May be outdated" : nil,
          marks: hidden
            ? []
            : WidgetArt.Lock.people(glance.needsReply.map { MailStory.initial($0.from.display) }),
          isPrivate: !hidden)
      } else {
        WidgetLockRectangle(
          title: MailGlanceText.lockScreenEmpty(glance, stale: stale),
          detail: MailGlanceText.checked(glance.checkedAt))
      }
    default: WidgetLockRectangle(title: "Mail", detail: message(entry.state))
    }
  }
  private func count(_ glance: MailGlance) -> String {
    let count = max(glance.counts.needReply, glance.needsReply.count)
    return count == 1 ? "1 waiting on you" : "\(count) waiting on you"
  }
}

/// The letter that has waited longest; a check mark when nobody is waiting.
struct MailNeedsYouCircular: View {
  let entry: MailNeedsYouEntry
  @Environment(\.redactionReasons) private var redaction
  var body: some View {
    switch entry.state {
    case .ready(let glance, let stale):
      if let first = glance.needsReply.first {
        let hidden = redaction.contains(.privacy)
        WidgetLockCircle(
          marks: WidgetArt.Lock.letter(hidden ? nil : MailStory.initial(first.from.display)),
          label: hidden ? "Someone is waiting" : "\(first.from.display) is waiting",
          isPrivate: !hidden)
      } else {
        // A check mark only for a fresh all clear; an old one cannot vouch for now.
        WidgetLockCircle(
          marks: glance.checkedAt == nil || stale
            ? WidgetArt.Lock.letter(nil) : WidgetArt.Lock.check,
          label: MailGlanceText.lockScreenEmpty(glance, stale: stale),
          dim: glance.checkedAt == nil || stale)
      }
    default:
      WidgetLockCircle(
        marks: WidgetArt.Lock.letter(nil), label: message(entry.state) ?? "", dim: true)
    }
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
    .supportedFamilies(.everySize)
    .contentMarginsDisabled()
  }
}

@main
struct NohmiWidgets: WidgetBundle {
  var body: some Widget {
    MailNeedsYouWidget()
    TodayWidget()
    MailNewSenderWidget()
    MailWaitingOnWidget()
    CalendarNextWidget()
    CalendarNowWidget()
    TodayChecklistWidget()
    RitualLiveActivity()
    // A bundle's body takes ten widgets, so Finances' five are grouped.
    FinanceWidgetGroup().body
    WorkspaceWidgetGroup().body
  }
}

struct WorkspaceWidgetGroup: WidgetBundle {
  var body: some Widget {
    WorkspacesWidget()
    DecisionsWidget()
    HabitsWidget()
    RecentNotesWidget()
    OneNoteWidget()
  }
}

struct FinanceWidgetGroup: WidgetBundle {
  var body: some Widget {
    FinanceVerdictWidget()
    FinanceLeftToSpendWidget()
    FinanceNextBillWidget()
    FinanceGoalWidget()
    FinanceNeedsYouWidget()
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
