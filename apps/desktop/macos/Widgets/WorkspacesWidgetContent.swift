import SwiftUI
import WidgetKit

// All of nohmi in one widget: how much waits in each workspace, and the one thing to know there.
// Shared by both widget bundles; each reads the same glance as its Today widget.

struct WorkspacesContent: View {
  let glance: TodayGlance
  let stale: Bool
  let now: Date
  let family: WidgetFamily
  /// False on a locked iPhone without the opt-in: counts stay, words go.
  var showsWords = true
  let bars: [WidgetArt.Bar]
  let url: (String) -> URL

  var body: some View {
    let lines = WorkspaceLine.lines(glance, now: now, stale: stale)
    // With nothing checked there is nothing to list, only which ones are unknown.
    if family == .systemSmall || !showsWords || lines.allSatisfy({ $0.count == nil }) {
      WidgetPicture(
        story: WorkspacesStory.small(lines, glance, now: now, stale: stale), family: family)
    } else {
      WidgetBoard(story: story(lines), family: family, count: lines.count) { frame, height in
        // Every workspace is here in every size, so four rows share a medium widget's sheet.
        let room = family == .systemMedium ? frame(140) / CGFloat(lines.count) : height
        ForEach(lines) { line in
          Link(destination: url(line.path)) {
            WidgetRow(
              title: family.isTall ? line.name : line.words,
              detail: family.isTall ? line.words : nil, titleIsPrivate: !family.isTall,
              detailIsPrivate: true, plain: frame.plain
            ) {
              WorkspaceDisc(line: line, plain: frame.plain)
            } trailing: {
              EmptyView()
            }
            .frame(height: min(height, room))
          }
          .accessibilityElement(children: .ignore)
          .accessibilityLabel(
            "\(line.name)\(line.count.map { ", \($0)" } ?? ""). \(line.words)")
        }
      }
    }
  }

  /// The day under its own sky, with how much needs the person in all.
  private func story(_ lines: [WorkspaceLine]) -> WidgetStory {
    let headline = TodayHeadline.make(
      glance, verdict: glance.effectiveVerdict(now: now, hostStale: stale), now: now)
    var story = TodayStory.story(
      headline, hour: TodayHeadline.hour(now, timeZone: glance.timeZone), bars: bars)
    story.title = WorkspacesStory.title(lines, glance, now: now, stale: stale)
    story.detail = nil
    story.titleIsPrivate = false
    return story
  }
}

/// How much waits in a workspace, in its color.
struct WorkspaceDisc: View {
  let line: WorkspaceLine
  let plain: Bool
  var body: some View {
    let color = plain ? Color.white : Color(art: WorkspaceLine.color(line.workspace))
    Group {
      if let count = line.count, count > 0 {
        Text("\(min(99, count))").font(.system(size: 12, weight: .bold))
          .foregroundStyle(plain ? .black : .white).frame(width: 23, height: 23)
          .background(color, in: Circle())
      } else {
        Circle().strokeBorder(
          color.opacity(line.count == nil ? 0.5 : 0.45),
          style: StrokeStyle(lineWidth: 2, dash: line.count == nil ? [2.5, 3] : [])
        ).frame(width: 23, height: 23)
      }
    }
    .accessibilityHidden(true)
  }
}
