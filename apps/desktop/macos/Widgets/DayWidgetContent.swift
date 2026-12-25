import SwiftUI
import WidgetKit

// The Calendar and Tasks pictures shared by the Mac widget bundle and the iPhone widget extension.
// Each platform supplies how an item is checked off, opened and joined.

/// The rest of the day as a sky, with one tap to join a meeting on the medium size.
struct CalendarPicture: View {
  let story: WidgetStory
  let family: WidgetFamily
  var join: URL? = nil
  var body: some View {
    WidgetPicture(story: story, family: family) { frame in
      if family == .systemMedium, let join {
        Link(destination: join) {
          WidgetAnswer(
            title: "Join", color: frame.plain ? .white : Color(hex: 0x0a1f45), frame: frame,
            height: 32
          )
          .frame(width: frame(68))
        }
        .frame(width: frame.size.width - frame(14), alignment: .trailing)
        .padding(.top, frame(14))
      }
    }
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
          } else {
            WidgetSideSheet(frame: frame, left: 152) { rows(frame) }
          }
        }
      }
    }
  }

  private var large: Bool { family == .systemLarge }
  /// A large widget's rows are 38 points tall.
  private var top: Double { WidgetSheet.top(rows: rowCount, each: 38) }
  private var middle: Double { showsSheet ? 126 + (top - 178) / 2 : 230 }
  private var picture: WidgetStory {
    let (story, large, middle) = (self.story, self.large, self.middle)
    let side = showsSheet && !large
    return WidgetStory(
      title: "", sky: .tasks, spoken: story.spoken,
      art: { canvas, plain in
        if large {
          return story.art(
            center: ArtPoint(canvas.width / 2, middle), radius: 96, stone: 13, plain: plain)
        }
        return side
          ? story.art(center: ArtPoint(76, 110), radius: 54, stone: 9, plain: plain)
          : story.art(
            center: ArtPoint(canvas.width / 2, 102), radius: 62, stone: 10, plain: plain)
      })
  }

  @ViewBuilder private func caption(_ frame: WidgetFrame) -> some View {
    let width = showsSheet && !large ? frame(152) : frame.size.width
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
    .offset(y: frame(large ? middle + 18 : 132))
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
