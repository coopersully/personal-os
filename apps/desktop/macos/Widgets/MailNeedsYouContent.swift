import SwiftUI
import WidgetKit

// "Needs you" on the Home Screen and the Mac desktop: who is waiting for a reply, as letters. Shared
// by both widget bundles, like MailNewSenderWidget.swift. Small is the letter that has waited
// longest, medium a letter for each of three people, and large a list under the first one. Every
// letter opens its own conversation.

struct MailNeedsYouContent: View {
  let state: MailWidgetState
  let now: Date
  let family: WidgetFamily
  @Environment(\.redactionReasons) private var redaction
  private var hidden: Bool { redaction.contains(.privacy) }

  /// Small widgets are one tap target, so they open the letter they show.
  static func url(_ state: MailWidgetState, family: WidgetFamily) -> URL {
    if family == .systemSmall, case .ready(let glance, _) = state, let first = glance.needsReply.first
    {
      return MailWidgetBackend.threadURL(first.threadId)
    }
    return MailWidgetBackend.mailURL
  }

  var body: some View {
    switch state {
    case .message(let message): WidgetPicture(story: .mail(message), family: family)
    case .signedOut: WidgetPicture(story: .mailSignedOut, family: family)
    case .ready(let glance, let stale):
      let story = MailStory.needsYou(
        glance, stale: stale, now: now,
        size: family == .systemSmall ? .small : family == .systemMedium ? .medium : .large,
        hidden: hidden)
      if family == .systemMedium {
        WidgetPicture(story: story, family: family) { frame in
          if !hidden { letters(Array(glance.needsReply.prefix(3)), frame).privacySensitive() }
        }
      } else if family == .systemLarge, !glance.needsReply.isEmpty {
        WidgetPicture(story: story, family: family, artHeight: 250) { frame in
          if !hidden { list(Array(glance.needsReply.prefix(3)), frame).privacySensitive() }
        }
      } else {
        WidgetPicture(story: story, family: family)
      }
    }
  }

  private func letters(_ rows: [MailGlanceNeedsReply], _ frame: WidgetFrame) -> some View {
    let middle = Double(frame.size.width) / frame.scale / 2
    return ZStack(alignment: .topLeading) {
      ForEach(Array(rows.enumerated()), id: \.element.id) { index, row in
        let place = Double(index) - Double(rows.count - 1) / 2
        Link(destination: MailWidgetBackend.threadURL(row.threadId)) {
          MailLetter(row: row, now: now, frame: frame)
        }
        .rotationEffect(.degrees(place * 3), anchor: UnitPoint(x: 0.5, y: 0.7))
        .offset(x: frame(middle + place * 114 - 54), y: frame(place == 0 ? 60 : 66))
      }
    }
  }

  private func list(_ rows: [MailGlanceNeedsReply], _ frame: WidgetFrame) -> some View {
    WidgetFootSheet(frame: frame, top: 210) {
      ForEach(rows) { row in
        Link(destination: MailWidgetBackend.threadURL(row.threadId)) {
          WidgetRow(
            title: row.from.display,
            detail: row.draftReady ? "Draft ready. \(row.subject)" : row.subject,
            plain: frame.plain
          ) {
            WidgetPerson(name: row.from.display, address: row.from.address, plain: frame.plain)
          } trailing: {
            MailWaited(raw: row.waitingSince, now: now, plain: frame.plain)
          }
          .frame(maxHeight: .infinity)
          .accessibilityElement(children: .combine)
        }
        if row.id != rows.last?.id { Divider().overlay(.primary.opacity(0.08)) }
      }
      if rows.count < 3 {
        // Rows keep one height, so one letter doesn't float in an empty sheet.
        ForEach(rows.count..<3, id: \.self) { _ in Color.clear.frame(maxHeight: .infinity) }
      }
    }
  }
}

extension WidgetStory {
  static func mail(_ message: String) -> WidgetStory { .message(message, nil) }
  static var mailSignedOut: WidgetStory {
    .message("Sign in to nohmi", "Then your mail shows here.")
  }
}

/// "3d", at the end of a row.
struct MailWaited: View {
  let raw: String
  let now: Date
  let plain: Bool
  var body: some View {
    Text(MailGlanceText.waited(raw, now: now)).font(.system(size: 12.5).monospacedDigit())
      .foregroundStyle(plain ? .white : WidgetSheet.quiet)
  }
}

/// One person's letter: who, about what and for how long.
private struct MailLetter: View {
  let row: MailGlanceNeedsReply
  let now: Date
  let frame: WidgetFrame
  var body: some View {
    let ink: Color = frame.plain ? .white : Color(art: .ink)
    VStack(alignment: .leading, spacing: frame(6)) {
      HStack(spacing: frame(5)) {
        WidgetPerson(
          name: row.from.display, address: row.from.address, plain: frame.plain, size: frame(22))
        Text(row.from.display.split(separator: " ").first.map(String.init) ?? row.from.display)
          .font(.system(size: frame(13), weight: .bold)).lineLimit(1).minimumScaleFactor(0.8)
      }
      Text(row.subject).font(.system(size: frame(13), weight: .medium)).lineLimit(2)
        .frame(height: frame(33), alignment: .topLeading)
      MailWaited(raw: row.waitingSince, now: now, plain: frame.plain)
      Spacer(minLength: 0)
    }
    .foregroundStyle(ink)
    .padding(frame(9))
    .frame(width: frame(108), height: frame(150), alignment: .topLeading)
    .background(
      frame.plain ? Color.white.opacity(0.18) : .white,
      in: RoundedRectangle(cornerRadius: frame(12), style: .continuous))
    .shadow(color: .black.opacity(frame.plain ? 0 : 0.14), radius: 3, y: 1)
    .accessibilityElement(children: .combine)
  }
}
