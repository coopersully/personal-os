import SwiftUI
import WidgetKit

// The Calendar and Tasks pictures shared by the Mac widget bundle and the iPhone widget extension.
// Each platform supplies how an item is checked off, opened and joined.

/// The two Calendar widgets: the next event, or all that is left of the day.
enum CalendarWidgetKind { case next, now }

/// The rest of the day as a sky, with one tap to join a meeting where there is room to press it. The
/// larger sizes list what the bars are.
struct CalendarPicture: View {
  let calendar: CalendarStory
  let kind: CalendarWidgetKind
  let family: WidgetFamily
  /// The event being joined, and its link.
  var join: (event: String, url: URL)? = nil
  let url: URL

  private var story: WidgetStory {
    switch (kind, family) {
    // The medium one has always led with the next event, over the whole day.
    case (.now, .systemMedium): return calendar.story(medium: true)
    case (.now, _): return calendar.day()
    case (.next, .systemSmall): return calendar.story(medium: false)
    case (.next, _): return calendar.story(medium: true, hours: 9)
    }
  }

  var body: some View {
    if family.isTall {
      let lines = calendar.lines(freeTime: kind == .now)
      let limit = kind == .next ? 3 : family.rows
      WidgetBoard(story: story, family: family, count: min(limit, lines.count)) { frame, height in
        ForEach(lines.prefix(limit)) { line in
          HStack(spacing: 8) {
            Link(destination: url) {
              WidgetRow(
                title: line.title, detail: line.detail,
                plain: frame.plain
              ) {
                WidgetDot(color: color(line), plain: frame.plain)
              } trailing: {
                EmptyView()
              }
            }
            .accessibilityElement(children: .combine)
            if let join, join.event == line.event?.id {
              Link(destination: join.url) {
                WidgetAnswer(title: "Join", color: Color(hex: 0x005be6), frame: frame, height: 28)
                  .frame(width: frame(60))
              }
            }
          }
          .frame(height: height)
        }
      }
    } else {
      WidgetPicture(story: story, family: family) { frame in
        if family == .systemMedium, let join {
          Link(destination: join.url) {
            WidgetAnswer(
              title: "Join", color: .white, ink: Color(hex: 0x0f3f8c), frame: frame, height: 32
            )
            .frame(width: frame(68))
          }
          .frame(width: frame.size.width - frame(14), alignment: .trailing)
          .padding(.top, frame(14))
        }
      }
    }
  }
  /// Free time is pale, like its block in the sky.
  private func color(_ line: CalendarStory.Line) -> Color {
    guard let event = line.event else { return Color(hex: 0xc9d6e6) }
    return Color(hex: 0x005be6).opacity(event.canBeNext ? 1 : 0.4)
  }
}

enum WidgetRowHeight {
  /// A row under or beside the arch, in design points.
  static func tasks(_ family: WidgetFamily, _ count: Int) -> Double {
    family == .systemLarge ? 38 : family == .systemMedium ? 43 : min(56, 340 / Double(max(1, count)))
  }
}

/// Today's items as an arch of stones with what is left under it. `rows` sit on a sheet beside or
/// below the arch; `below` is the one line under a small one.
struct TasksPicture<Below: View, Rows: View>: View {
  let story: TasksStory
  let family: WidgetFamily
  /// What is on the sheet: none when there is nothing to list, or nothing that may be shown.
  let rowCount: Int
  /// False for an old answer, which can't say today is clear.
  var isFresh = true
  var note: String? = nil
  @ViewBuilder var below: (WidgetFrame) -> Below
  @ViewBuilder var rows: (WidgetFrame) -> Rows
  @ScaledMetric(relativeTo: .headline) private var unit = 1.0

  private var showsSheet: Bool { family != .systemSmall && rowCount > 0 }

  var body: some View {
    if story.number == nil {
      WidgetPicture(
        story: WidgetStory(
          title: isFresh ? "Clear for today" : "Clear when last checked", note: note,
          sky: isFresh ? .tasks : .fog), family: family)
    } else {
      WidgetPicture(story: picture, family: family, artHeight: showsSheet && large ? top + 22 : nil) {
        frame in
        caption(frame)
        if showsSheet {
          if large {
            WidgetFootSheet(frame: frame, top: top) { rows(frame) }
          } else if wide {
            WidgetSideSheet(
              frame: frame, left: 356,
              height: Double(rowCount) * WidgetRowHeight.tasks(family, rowCount) + 18
            ) { rows(frame) }
          } else {
            WidgetSideSheet(frame: frame, left: 152) { rows(frame) }
          }
        }
      }
    }
  }

  private var large: Bool { family == .systemLarge }
  private var wide: Bool { family == .systemExtraLarge }
  private var top: Double {
    WidgetSheet.top(rows: rowCount, each: WidgetRowHeight.tasks(family, rowCount))
  }
  private var middle: Double { showsSheet && large ? 126 + (top - 178) / 2 : 230 }
  private var picture: WidgetStory {
    let (story, tall, middle) = (self.story, family.isTall, self.middle)
    let side = showsSheet && !large
    let center = side && tall ? 178.0 : nil
    return WidgetStory(
      title: "", sky: .tasks, spoken: story.spoken,
      art: { canvas, plain in
        if tall {
          return story.art(
            center: ArtPoint(center ?? canvas.width / 2, middle), radius: 96, stone: 13,
            plain: plain)
        }
        return side
          ? story.art(center: ArtPoint(76, 110), radius: 54, stone: 9, plain: plain)
          : story.art(
            center: ArtPoint(canvas.width / 2, 102), radius: 62, stone: 10, plain: plain)
      })
  }

  @ViewBuilder private func caption(_ frame: WidgetFrame) -> some View {
    let width = showsSheet && !large ? frame(wide ? 356 : 152) : frame.size.width
    let words = note ?? (story.isDone ? "Clear for today" : nil)
    Group {
      if let words {
        Text(words).font(.system(size: 13.5 * unit, weight: .semibold)).lineLimit(1)
          .minimumScaleFactor(0.75)
      } else if family == .systemSmall {
        below(frame)
      }
    }
    .foregroundStyle(.white)
    .padding(.horizontal, frame(12))
    .frame(width: width, height: frame(30))
    .offset(y: frame(family.isTall ? middle + 18 : 132))
  }
}

/// The open circle and title of one item, on the sky or on a sheet.
struct TaskLine<Check: View>: View {
  let title: String
  var detail: String? = nil
  let url: URL
  let plain: Bool
  @ViewBuilder var check: () -> Check
  var body: some View {
    HStack(spacing: 9) {
      check()
      Link(destination: url) {
        WidgetRow(title: title, detail: detail, plain: plain) {
          EmptyView()
        } trailing: {
          EmptyView()
        }
      }
      .accessibilityElement(children: .combine)
    }
  }
}
