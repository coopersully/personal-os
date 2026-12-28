import SwiftUI
import WidgetKit

// "Waiting on": who the person is waiting to hear back from, by name, longest first. A row opens a
// reply to that person (a nudge) for review; nothing is sent from the widget. Shared by the Mac
// widget bundle and the iPhone widget extension, like MailNewSenderWidget.swift.

struct MailWaitingOnEntry: TimelineEntry {
  let date: Date
  let state: MailWidgetState
}

struct MailWaitingOnProvider: TimelineProvider {
  func placeholder(in context: Context) -> MailWaitingOnEntry {
    MailWaitingOnEntry(date: Date(), state: .ready(Self.sample, stale: false))
  }
  func getSnapshot(in context: Context, completion: @escaping (MailWaitingOnEntry) -> Void) {
    if context.isPreview { return completion(placeholder(in: context)) }
    Task { completion(MailWaitingOnEntry(date: Date(), state: await MailWidgetBackend.state(accountIds: []))) }
  }
  func getTimeline(in context: Context, completion: @escaping (Timeline<MailWaitingOnEntry>) -> Void) {
    Task {
      let now = Date()
      let state = await MailWidgetBackend.state(accountIds: [])
      // "How long" keeps counting between requests.
      let entries = [0, 30, 60].map {
        MailWaitingOnEntry(date: now.addingTimeInterval(Double($0) * 60), state: state)
      }
      completion(Timeline(entries: entries, policy: .after(now.addingTimeInterval(60 * 60))))
    }
  }
  static let sample: MailGlance = {
    func ago(_ days: Double) -> String {
      ISO8601DateFormatter().string(from: Date().addingTimeInterval(-days * 86400))
    }
    func row(_ name: String, _ subject: String, _ days: Double) -> MailGlanceWaitingOn {
      MailGlanceWaitingOn(
        threadId: UUID().uuidString, accountId: "sample",
        person: MailGlancePerson(name: name, address: ""), subject: subject, since: ago(days))
    }
    return MailGlance(
      version: 1, accounts: [], needsReply: [],
      waitingOn: [row("Pat Rivera", "Quote for the deck", 4), row("Dr. Hale", "Lab results", 2)],
      nextNewSender: nil,
      counts: MailGlanceCounts(needReply: 0, waiting: 2, newSenders: 0, handledToday: 0),
      checkedAt: ago(0.01), generatedAt: ago(0))
  }()
}

/// The layout, separate from the provider so it can be rendered and checked outside a widget host.
struct MailWaitingOnContent: View {
  let entry: MailWaitingOnEntry
  let family: WidgetFamily
  @Environment(\.redactionReasons) private var redaction
  private var hidden: Bool { redaction.contains(.privacy) }

  /// Small widgets are one tap target, so they open a nudge to the person they name.
  static func url(_ entry: MailWaitingOnEntry, family: WidgetFamily) -> URL {
    if family == .systemSmall, case .ready(let glance, _) = entry.state,
      let first = glance.waitingOn.first
    {
      return MailWidgetBackend.nudgeURL(first.threadId)
    }
    return MailWidgetBackend.mailURL
  }

  var body: some View {
    switch entry.state {
    case .message(let message): WidgetPicture(story: .mail(message), family: family)
    case .signedOut: WidgetPicture(story: .mailSignedOut, family: family)
    case .ready(let glance, let stale):
      let story = MailStory.waitingOn(glance, stale: stale, now: entry.date, hidden: hidden)
      WidgetBoard(story: story, family: family, count: hidden ? 0 : glance.waitingOn.count) {
        frame, height in
        ForEach(glance.waitingOn.prefix(family.rows)) { row in
          Link(destination: MailWidgetBackend.nudgeURL(row.threadId)) {
            WidgetRow(title: row.person.display, detail: row.subject, plain: frame.plain) {
              WidgetPerson(
                name: row.person.display, address: row.person.address, plain: frame.plain, size: 26)
            } trailing: {
              MailWaited(raw: row.since, now: entry.date, plain: frame.plain)
            }
            .frame(height: height)
            .accessibilityElement(children: .combine)
            .accessibilityHint("Opens a reply to nudge them")
          }
        }
        .privacySensitive()
      }
    }
  }
}

struct MailWaitingOnWidget: Widget {
  let kind = "app.personal-os.mail-waiting-on"
  var body: some WidgetConfiguration {
    StaticConfiguration(kind: kind, provider: MailWaitingOnProvider()) { entry in
      MailWaitingOnView(entry: entry)
    }
    .configurationDisplayName("Waiting on")
    .description("Who you're waiting to hear back from. Tap someone to write a nudge.")
    .supportedFamilies(.everySize)
    .contentMarginsDisabled()
  }
}

struct MailWaitingOnView: View {
  let entry: MailWaitingOnEntry
  @Environment(\.widgetFamily) private var family
  var body: some View {
    content.widgetURL(MailWaitingOnContent.url(entry, family: family))
  }
  @ViewBuilder private var content: some View {
    #if os(iOS)
      if family.isOnLockScreen {
        MailWaitingOnLock(entry: entry, family: family)
      } else {
        MailWaitingOnContent(entry: entry, family: family)
      }
    #else
      MailWaitingOnContent(entry: entry, family: family)
    #endif
  }
}
