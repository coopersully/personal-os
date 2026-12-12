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

/// The layout, separate from WidgetKit's environment so it can be rendered outside a widget host.
struct MailWaitingOnContent: View {
  let entry: MailWaitingOnEntry
  let family: WidgetFamily
  var interactive = true
  private var limit: Int { family == .systemSmall ? 2 : 3 }
  var body: some View {
    VStack(alignment: .leading, spacing: 5) {
      Text("Waiting on").font(.headline).foregroundStyle(MailWidgetBackend.mailAccent)
      switch entry.state {
      case .ready(let glance, let stale):
        if glance.waitingOn.isEmpty {
          Spacer(minLength: 0)
          Text(glance.checkedAt == nil ? "Mail is still checking." : "You're not waiting on anyone.")
            .font(family == .systemSmall ? .callout.weight(.semibold) : .title3.weight(.semibold))
          Spacer(minLength: 0)
        } else {
          ForEach(glance.waitingOn.prefix(limit)) { row in
            if interactive {
              Link(destination: MailWidgetBackend.nudgeURL(row.threadId)) { label(row) }
            } else {
              label(row)
            }
          }
          Spacer(minLength: 0)
        }
        Text(footer(glance, stale: stale)).font(.caption2).foregroundStyle(.secondary)
          .lineLimit(1)
      case .signedOut:
        Spacer(minLength: 0)
        Text("Open nohmi to sign in").font(.callout).foregroundStyle(.secondary)
        Spacer(minLength: 0)
      case .message(let text):
        Spacer(minLength: 0)
        Text(text).font(.callout).foregroundStyle(.secondary)
        Spacer(minLength: 0)
      }
    }
    .frame(maxWidth: .infinity, alignment: .leading)
  }
  @ViewBuilder private func label(_ row: MailGlanceWaitingOn) -> some View {
    HStack(alignment: .firstTextBaseline, spacing: 6) {
      VStack(alignment: .leading, spacing: 1) {
        Text(row.person.display).font(.subheadline.weight(.semibold)).lineLimit(1)
        Text(row.subject).font(.caption).foregroundStyle(.secondary).lineLimit(1)
      }
      Spacer(minLength: 4)
      Text(MailGlanceText.waited(row.since, now: entry.date))
        .font(.caption.monospacedDigit()).foregroundStyle(.secondary)
    }
    .accessibilityElement(children: .combine)
    .accessibilityHint("Opens a reply to nudge them")
  }
  private func footer(_ glance: MailGlance, stale: Bool) -> String {
    let checked = MailGlanceText.checked(glance.checkedAt) ?? ""
    return stale ? [checked, "May be outdated"].filter { !$0.isEmpty }.joined(separator: " · ")
      : checked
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
    .supportedFamilies([.systemSmall, .systemMedium])
  }
}

struct MailWaitingOnView: View {
  let entry: MailWaitingOnEntry
  @Environment(\.widgetFamily) private var family
  var body: some View {
    MailWaitingOnContent(entry: entry, family: family)
      .containerBackground(.background, for: .widget)
      .widgetURL(MailWidgetBackend.mailURL)
  }
}
