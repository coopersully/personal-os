import SwiftUI
import WidgetKit

// The Lock Screen's two shapes for a drawing (WidgetLockArt.swift). iOS draws the Lock Screen in one
// color, so a drawing is white with cut-outs. Words always carry the answer on their own.

extension WidgetFamily {
  var isOnLockScreen: Bool {
    [.accessoryInline, .accessoryRectangular, .accessoryCircular].contains(self)
  }
}

/// Two lines of words with the drawing under them.
struct WidgetLockRectangle: View {
  let title: String
  var detail: String? = nil
  /// How old the answer is. It takes the drawing's place, which would be old too.
  var note: String? = nil
  var marks: [ArtMark] = []
  /// Covered while the iPhone is locked, where the person asked iOS to do that.
  var isPrivate = false
  var body: some View {
    GeometryReader { proxy in
      let scale = min(
        Double(proxy.size.width) / WidgetArt.Lock.rectangle.width,
        Double(proxy.size.height) / WidgetArt.Lock.rectangle.height)
      ZStack(alignment: .topLeading) {
        if note == nil { WidgetArtView(marks: marks, scale: scale) }
        VStack(alignment: .leading, spacing: 0) {
          Text(title).font(.system(size: 16 * scale, weight: .semibold)).widgetAccentable()
          if let detail { Text(detail).font(.system(size: 13.5 * scale, weight: .medium)) }
          if let note {
            Text(note).font(.system(size: 13.5 * scale, weight: .medium))
              .foregroundStyle(.secondary)
          }
        }
        .lineLimit(1).minimumScaleFactor(0.8)
      }
      .privacySensitive(isPrivate)
      .frame(width: proxy.size.width, height: proxy.size.height, alignment: .topLeading)
    }
    .accessibilityElement(children: .combine)
    .containerBackground(.clear, for: .widget)
  }
}

struct WidgetLockCircle: View {
  let marks: [ArtMark]
  let label: String
  /// Not a current answer.
  var dim = false
  var isPrivate = false
  var body: some View {
    GeometryReader { proxy in
      ZStack {
        AccessoryWidgetBackground()
        WidgetArtView(
          marks: marks,
          scale: Double(min(proxy.size.width, proxy.size.height)) / WidgetArt.Lock.circle.width
        )
        .opacity(dim ? 0.55 : 1)
        .privacySensitive(isPrivate)
      }
    }
    .clipShape(Circle())
    .accessibilityElement(children: .ignore)
    .accessibilityLabel(Text(label))
    .containerBackground(.clear, for: .widget)
  }
}
