import SwiftUI
import WidgetKit

// The look every nohmi widget shares, on the Mac and the iPhone (apps/mobile/targets/widgets links
// this file): a sky, one drawing made of plain shapes (WidgetArt.swift) and one sentence. Buttons
// sit on a light sheet. A widget the person tinted has no sky, so shape carries the meaning and
// everything is drawn in white. docs/design/pictures.md is the contract.

extension Color {
  init(art color: ArtColor) {
    self.init(
      .sRGB, red: Double((color.hex >> 16) & 0xff) / 255,
      green: Double((color.hex >> 8) & 0xff) / 255, blue: Double(color.hex & 0xff) / 255,
      opacity: color.alpha)
  }
  init(hex: UInt32) { self.init(art: ArtColor(hex)) }
}

private struct WidgetDrawsOwnSkyKey: EnvironmentKey { static let defaultValue = false }
extension EnvironmentValues {
  /// Set where a widget is drawn outside a widget host, which leaves its background out.
  var widgetDrawsOwnSky: Bool {
    get { self[WidgetDrawsOwnSkyKey.self] }
    set { self[WidgetDrawsOwnSkyKey.self] = newValue }
  }
}

struct WidgetSkyView: View {
  let sky: WidgetSky
  var body: some View {
    let colors = sky.colors.map(Color.init(hex:))
    LinearGradient(
      stops: [
        .init(color: colors[0], location: 0), .init(color: colors[1], location: 0.62),
        .init(color: colors[2], location: 1),
      ], startPoint: .top, endPoint: .bottom)
  }
}

/// Paints shapes at `scale`. Decorative: the words beside it say the same thing.
struct WidgetArtView: View {
  let marks: [ArtMark]
  let scale: Double
  @Environment(\.widgetRenderingMode) private var mode

  var body: some View {
    Group {
      // A tinted widget keeps only opacity, so dark strokes on white become cut-outs. Black goes
      // underneath because brightness alone would turn a faint glow solid.
      if mode == .accented {
        Color.white.mask { canvas.background(.black).compositingGroup().luminanceToAlpha() }
      } else {
        canvas
      }
    }
    .accessibilityHidden(true)
  }

  private var canvas: some View {
    Canvas { context, size in
      context.scaleBy(x: scale, y: scale)
      for mark in marks {
        var layer = context
        if let clip = mark.clip { layer.clip(to: Path(art: clip)) }
        if let fade = mark.fade {
          layer.clipToLayer { mask in
            mask.fill(
              Path(CGRect(x: 0, y: 0, width: size.width / scale, height: size.height / scale)),
              with: .linearGradient(
                Gradient(colors: [.clear, .black]), startPoint: CGPoint(x: 0, y: fade.lowerBound),
                endPoint: CGPoint(x: 0, y: fade.upperBound)))
          }
        }
        Self.draw(mark, in: layer)
      }
    }
  }

  private static func draw(_ mark: ArtMark, in context: GraphicsContext) {
    let shading: GraphicsContext.Shading
    let color: Color
    switch mark.paint {
    case .color(let one):
      color = Color(art: one)
      shading = .color(color)
    case .gradient(let stops, let from, let to):
      color = .white
      shading = .linearGradient(
        Gradient(stops: stops.map { .init(color: Color(art: $0.color), location: $0.at) }),
        startPoint: CGPoint(x: from.x, y: from.y), endPoint: CGPoint(x: to.x, y: to.y))
    }
    switch mark.shape {
    case .fill(let path): context.fill(Path(art: path), with: shading)
    case .stroke(let path, let line):
      context.stroke(
        Path(art: path), with: shading,
        style: StrokeStyle(
          lineWidth: line.width, lineCap: .round, lineJoin: .round,
          dash: line.dash.map { CGFloat($0) }))
    case .text(let text):
      let resolved = context.resolve(
        Text(text.value).font(.system(size: text.size, weight: text.bold ? .bold : .medium))
          .foregroundStyle(color))
      let whole = resolved.measure(in: CGSize(width: 1000, height: 1000))
      let width = min(whole.width, text.width.map { CGFloat($0) } ?? whole.width)
      let x = CGFloat(text.at.x) - (text.anchor == .center ? width / 2 : 0)
      context.draw(
        resolved,
        in: CGRect(
          x: x, y: CGFloat(text.at.y) - resolved.firstBaseline(in: whole), width: width,
          height: whole.height))
    }
  }
}

extension Path {
  init(art: ArtPath) {
    self.init { path in
      func at(_ p: ArtPoint) -> CGPoint { CGPoint(x: p.x, y: p.y) }
      for step in art.steps {
        switch step {
        case .move(let p): path.move(to: at(p))
        case .line(let p): path.addLine(to: at(p))
        case .curve(let a, let b, let c): path.addCurve(to: at(c), control1: at(a), control2: at(b))
        case .close: path.closeSubpath()
        }
      }
    }
  }
}

/// Where things go on one widget: `scale` turns design points into the widget's own.
struct WidgetFrame {
  let size: CGSize
  let scale: Double
  /// Tinted or drawn in one color: no sky, no light sheet, white words.
  let plain: Bool
  func callAsFunction(_ points: Double) -> CGFloat { CGFloat(points * scale) }
}

extension WidgetFamily {
  /// Large, and the Mac's extra large beside it: twice a small widget's height.
  var isTall: Bool { self == .systemLarge || self == .systemExtraLarge }
  /// How many rows fit on its sheet. A small widget has none.
  var rows: Int {
    switch self {
    case .systemMedium: return 3
    case .systemLarge: return 5
    case .systemExtraLarge: return 7
    default: return 0
    }
  }
}
extension [WidgetFamily] {
  /// Every size this platform has. A widget that can answer in all of them offers all of them.
  static var everySize: [WidgetFamily] {
    #if os(iOS)
      [
        .systemSmall, .systemMedium, .systemLarge, .accessoryInline, .accessoryRectangular,
        .accessoryCircular,
      ]
    #else
      [.systemSmall, .systemMedium, .systemLarge, .systemExtraLarge]
    #endif
  }
}

/// One widget: the sky, its drawing, the words at the top and whatever is pressed over them.
struct WidgetPicture<Extra: View>: View {
  let story: WidgetStory
  let family: WidgetFamily
  /// How much of a wide widget the words may use, in design points. Nil is all of it.
  var wordsWidth: Double? = nil
  /// The part of the widget the drawing keeps to, when a sheet covers the rest.
  var artWidth: Double? = nil
  var artHeight: Double? = nil
  /// How much of the drawing's foot is under that sheet.
  var artCovered = 0.0
  /// How much of its right edge is.
  var artBeside = 0.0
  @ViewBuilder var extra: (WidgetFrame) -> Extra
  @Environment(\.widgetRenderingMode) private var mode
  @Environment(\.showsWidgetContainerBackground) private var showsBackground
  @Environment(\.redactionReasons) private var redaction
  @Environment(\.widgetDrawsOwnSky) private var drawsSky

  var body: some View {
    GeometryReader { proxy in
      let design = family.isTall ? 382.0 : WidgetArt.height
      let scale = max(0.1, Double(proxy.size.height) / design)
      let plain = mode != .fullColor || !(showsBackground || drawsSky)
      let frame = WidgetFrame(size: proxy.size, scale: scale, plain: plain)
      let canvas = ArtCanvas(
        width: artWidth ?? Double(proxy.size.width) / scale, height: artHeight ?? design,
        covered: artCovered, beside: artBeside)
      ZStack(alignment: .topLeading) {
        // A placeholder has no answer yet, so it shows no drawing.
        if !redaction.contains(.placeholder) {
          WidgetArtView(marks: story.art(canvas, plain), scale: scale)
            // A tinted sheet lets what is under it through, so there the drawing stops at its edge.
            .frame(
              width: plain && artBeside > 0 ? frame(canvas.width) : nil,
              height: plain && artCovered > 0 ? frame(canvas.floor) : nil
            )
            .clipped()
            // Where the redaction is known, the story has already drawn what may be seen.
            .privacySensitive(
              (story.titleIsPrivate || story.detailIsPrivate) && !redaction.contains(.privacy))
        }
        WidgetWords(story: story, family: family, narrow: wordsWidth != nil, scale: min(1, scale))
          .foregroundStyle(plain || !story.sky.isPale ? .white : Color(art: .ink))
          .padding(.vertical, frame(14)).padding(.leading, frame(15))
          .padding(.trailing, frame(wordsWidth == nil ? 15 : 6))
          .frame(
            width: wordsWidth.map { frame($0) } ?? proxy.size.width, alignment: .topLeading)
        extra(frame)
      }
      .frame(width: proxy.size.width, height: proxy.size.height, alignment: .topLeading)
      .background { if drawsSky { WidgetSkyView(sky: story.sky) } }
      .clipped()
    }
    // Larger text would cover the drawing; the page in nohmi grows as far as the person asks.
    .dynamicTypeSize(...DynamicTypeSize.xLarge)
    .containerBackground(for: .widget) { WidgetSkyView(sky: story.sky) }
  }
}

extension WidgetPicture where Extra == EmptyView {
  init(
    story: WidgetStory, family: WidgetFamily, wordsWidth: Double? = nil, artWidth: Double? = nil,
    artHeight: Double? = nil
  ) {
    self.init(
      story: story, family: family, wordsWidth: wordsWidth, artWidth: artWidth,
      artHeight: artHeight
    ) { _ in EmptyView() }
  }
}

/// The sentence and its one line of support. Read as one by VoiceOver, with the drawing's labels.
struct WidgetWords: View {
  let story: WidgetStory
  let family: WidgetFamily
  /// Beside a sheet or a card.
  var narrow = false
  /// Below 1 on a widget smaller than the design, such as an iPhone SE's.
  var scale = 1.0
  @Environment(\.redactionReasons) private var redaction
  @ScaledMetric(relativeTo: .headline) private var unit = 1.0

  private var titleSize: Double {
    if story.bigTitle { return family == .systemExtraLarge ? 46 : 38 }
    if family == .systemExtraLarge { return 27 }
    if narrow { return 16 }
    switch family {
    case .systemLarge: return 23
    case .systemMedium: return 19
    default: return story.title.count > 15 ? 17 : 19
    }
  }
  private var small: Double { family == .systemExtraLarge ? 16 : 13 }
  private func size(_ points: Double) -> CGFloat { points * unit * scale }
  var body: some View {
    VStack(alignment: .leading, spacing: 3) {
      if let caption = story.caption {
        Text(caption).font(.system(size: size(small), weight: .semibold)).lineLimit(1)
      }
      // A drawing that holds its own number needs no title.
      if !story.title.isEmpty {
        Text(story.title)
        .font(.system(size: size(titleSize), weight: .bold)).tracking(-0.3)
        .lineLimit(story.bigTitle ? 1 : family == .systemSmall ? 3 : 4)
        .minimumScaleFactor(story.bigTitle ? 0.5 : 0.75)
        .privacySensitive(story.titleIsPrivate)
        .widgetAccentable()
      }
      if let detail = story.detail, !detail.isEmpty {
        Text(detail).font(.system(size: size(small), weight: .medium))
          .lineLimit(story.note == nil ? story.detailLines : 1).minimumScaleFactor(0.85)
          .privacySensitive(story.detailIsPrivate)
      }
      if let note = story.note {
        Text(note).font(.system(size: size(small - 1), weight: .medium)).opacity(0.85).lineLimit(1)
          .minimumScaleFactor(0.8)
      }
    }
    // The drawing's own labels, unless what they say is redacted.
    .accessibilityElement(children: .ignore)
    .accessibilityLabel(Text(redaction.isEmpty ? story.label : story.redactedLabel))
  }
}

// MARK: Sheets

enum WidgetSheet {
  static let paper = Color(hex: 0xfaf9f7)
  static let quiet = Color(hex: 0x626268)
  /// Where the sheet of a large widget starts, in design points, with `extra` for a closing line.
  static func top(rows: Int, each: Double, extra: Double = 0) -> Double {
    382 - Double(rows) * each - extra - 14
  }
}

extension View {
  /// The light paper that holds rows and buttons. Without a sky it is only a paler patch.
  func widgetSheet(_ plain: Bool, radius: CGFloat = 18) -> some View {
    self.foregroundStyle(plain ? .white : Color(art: .ink))
      .background(
        plain ? Color.white.opacity(0.16) : WidgetSheet.paper,
        in: RoundedRectangle(cornerRadius: radius, style: .continuous))
  }
}

/// One question on a stack of paper: decisions always show as a stack, with Yes at the right.
struct WidgetQuestion<Buttons: View>: View {
  let title: String
  let detail: String
  var secondDetail: String? = nil
  var isPrivate = false
  let frame: WidgetFrame
  @ViewBuilder var buttons: () -> Buttons
  @ScaledMetric(relativeTo: .headline) private var unit = 1.0

  var body: some View {
    let width = frame.size.width - frame(126 + 14)
    ZStack(alignment: .top) {
      sheet(0.3).frame(width: width - frame(32), height: frame(122)).offset(y: frame(16))
      sheet(0.6).frame(width: width - frame(16), height: frame(122)).offset(y: frame(8))
      VStack(alignment: .leading, spacing: 2) {
        Text(title).font(.system(size: 16.5 * unit, weight: .bold)).lineLimit(2)
          .minimumScaleFactor(0.75)
        Text(detail).font(.system(size: 12.5 * unit, weight: .medium))
          .foregroundStyle(frame.plain ? .white : WidgetSheet.quiet).lineLimit(1)
        if let secondDetail {
          Text(secondDetail).font(.system(size: 12.5 * unit, weight: .medium))
            .foregroundStyle(frame.plain ? .white : WidgetSheet.quiet).lineLimit(1)
        }
        Spacer(minLength: 0)
        HStack(spacing: frame(8)) { buttons() }
      }
      .privacySensitive(isPrivate)
      .padding(frame(12))
      .frame(width: width, height: frame(124), alignment: .topLeading)
      .widgetSheet(frame.plain)
    }
    .offset(x: frame(126), y: frame(15))
  }
  private func sheet(_ opacity: Double) -> some View {
    RoundedRectangle(cornerRadius: 18, style: .continuous)
      .fill(frame.plain ? Color.white.opacity(opacity * 0.25) : Color.white.opacity(opacity))
  }
}

/// The face of a Yes or No button; the primary one takes the workspace's color.
struct WidgetAnswer: View {
  let title: String
  /// Nil is the quiet answer.
  var color: Color? = nil
  var ink: Color? = nil
  let frame: WidgetFrame
  var height: Double = 36
  @ScaledMetric(relativeTo: .headline) private var unit = 1.0
  var body: some View {
    Text(title).font(.system(size: (height > 30 ? 15 : 13) * unit, weight: .semibold)).lineLimit(1)
      .foregroundStyle(
        frame.plain ? (color == nil ? .white : .black) : ink ?? (color == nil ? Color(art: .ink) : .white))
      .frame(maxWidth: .infinity).frame(height: frame(height))
      .background(
        frame.plain
          ? Color.white.opacity(color == nil ? 0.2 : 0.9) : color ?? Color(hex: 0xefeeeb),
        in: Capsule())
      .contentShape(Capsule())
  }
}

/// The answer just given, with its Undo, under the words of a question.
struct WidgetUndo<Undo: View>: View {
  let summary: String
  let frame: WidgetFrame
  @ViewBuilder var undo: () -> Undo
  @ScaledMetric(relativeTo: .headline) private var unit = 1.0
  var body: some View {
    VStack(alignment: .leading, spacing: 5) {
      Spacer(minLength: 0)
      Text(summary).font(.system(size: 12 * unit, weight: .medium)).lineLimit(3)
        .minimumScaleFactor(0.85)
      undo()
    }
    .foregroundStyle(.white)
    .frame(width: frame(98), height: frame(142), alignment: .bottomLeading)
    .offset(x: frame(15), y: frame(14))
  }
}

struct WidgetUndoLabel: View {
  @ScaledMetric(relativeTo: .headline) private var unit = 1.0
  var body: some View {
    Text("Undo").font(.system(size: 13 * unit, weight: .semibold)).foregroundStyle(.white)
      .padding(.horizontal, 12).padding(.vertical, 5)
      .background(.white.opacity(0.22), in: Capsule())
  }
}

/// A row on a sheet: whatever leads it, one name and one quiet line.
struct WidgetRow<Leading: View, Trailing: View>: View {
  let title: String
  var detail: String? = nil
  var titleIsPrivate = false
  var detailIsPrivate = false
  let plain: Bool
  @ViewBuilder var leading: () -> Leading
  @ViewBuilder var trailing: () -> Trailing
  @ScaledMetric(relativeTo: .headline) private var unit = 1.0
  var body: some View {
    HStack(spacing: 9) {
      leading()
      VStack(alignment: .leading, spacing: 0) {
        Text(title).font(.system(size: 14 * unit, weight: .semibold)).lineLimit(1)
          .privacySensitive(titleIsPrivate)
        if let detail, !detail.isEmpty {
          Text(detail).font(.system(size: 12 * unit)).lineLimit(1)
            .foregroundStyle(plain ? .white : WidgetSheet.quiet)
            .privacySensitive(detailIsPrivate)
        }
      }
      .frame(maxWidth: .infinity, alignment: .leading)
      trailing()
    }
  }
}

/// The open circle that checks an item off.
struct WidgetCheck: View {
  let color: Color
  let plain: Bool
  var body: some View {
    Circle().strokeBorder(plain ? .white : color, lineWidth: 2).frame(width: 22, height: 22)
      .contentShape(Circle().inset(by: -8))
  }
}

/// A person's initial on their own color.
struct WidgetPerson: View {
  let name: String
  let address: String
  let plain: Bool
  var size: CGFloat = 30
  var body: some View {
    Text(MailStory.initial(name)).font(.system(size: size * 0.46, weight: .bold))
      .foregroundStyle(plain ? .black : .white).frame(width: size, height: size)
      .background(plain ? .white : Color(art: MailStory.color(address)), in: Circle())
      .accessibilityHidden(true)
  }
}

/// The rows of a medium widget, on the sheet beside its drawing.
struct WidgetSideSheet<Rows: View>: View {
  let frame: WidgetFrame
  var left: Double = 150
  @ViewBuilder var rows: () -> Rows
  var body: some View {
    VStack(spacing: 0) { rows() }
      .padding(.horizontal, frame(12))
      .frame(width: frame.size.width - frame(left + 12), height: frame.size.height - frame(24))
      .widgetSheet(frame.plain)
      .offset(x: frame(left), y: frame(12))
  }
}

/// The rows of an extra large widget: the sheet is its whole right side, as it is a large one's foot.
struct WidgetWideSheet<Rows: View>: View {
  let frame: WidgetFrame
  let left: Double
  @ViewBuilder var rows: () -> Rows
  var body: some View {
    VStack(spacing: 0) { rows() }
      .padding(.horizontal, frame(18))
      .frame(width: frame.size.width - frame(left), height: frame.size.height)
      .foregroundStyle(frame.plain ? .white : Color(art: .ink))
      .background(
        frame.plain ? Color.white.opacity(0.16) : WidgetSheet.paper,
        in: UnevenRoundedRectangle(
          topLeadingRadius: 22, bottomLeadingRadius: 22, style: .continuous))
      .offset(x: frame(left))
  }
}

/// A widget that lists what is behind its answer. Small is the drawing alone. Medium and extra large
/// put the rows on a sheet beside it, and large on a sheet below it. With nothing to say there, every
/// size is the drawing.
struct WidgetBoard<Rows: View>: View {
  let story: WidgetStory
  let family: WidgetFamily
  /// How many rows there are; `family.rows` says how many fit.
  let count: Int
  /// Height below the rows of a large widget, for a closing line.
  var closing = 0.0
  /// One row, as high as the closure is told.
  @ViewBuilder var rows: (WidgetFrame, _ height: CGFloat) -> Rows

  var body: some View {
    let shown = min(count, family.rows)
    // A closing line still has its sheet when nothing is listed above it.
    if shown == 0, !(family.isTall && closing > 0) {
      WidgetPicture(story: story, family: family)
    } else if family == .systemLarge {
      let each = shown > 4 ? 40.0 : 44
      let top = WidgetSheet.top(rows: shown, each: each, extra: closing)
      WidgetPicture(story: story, family: family, artHeight: top + 22, artCovered: 22) { frame in
        WidgetFootSheet(frame: frame, top: top) { rows(frame, frame(each)) }
      }
    } else if family == .systemExtraLarge {
      let each = min(64, (360 - closing) / Double(max(1, shown)))
      WidgetPicture(
        story: story, family: family, wordsWidth: 350, artWidth: 356, artBeside: 22
      ) { frame in
        WidgetWideSheet(frame: frame, left: 356) { rows(frame, frame(each)) }
      }
    } else {
      WidgetPicture(story: story, family: family, wordsWidth: 147, artWidth: 152) { frame in
        WidgetSideSheet(frame: frame, left: 152) { rows(frame, frame(45)) }
      }
    }
  }
}

/// A quiet last line on a sheet.
struct WidgetClosing: View {
  let words: String
  let frame: WidgetFrame
  var body: some View {
    Text(words).font(.system(size: frame(12))).lineLimit(1)
      .foregroundStyle(frame.plain ? .white : WidgetSheet.quiet)
      .frame(maxWidth: .infinity, alignment: .leading).frame(height: frame(20))
  }
}

/// A workspace's color at the start of a row.
struct WidgetDot: View {
  let color: Color
  let plain: Bool
  var body: some View { Circle().fill(plain ? .white : color).frame(width: 8, height: 8) }
}

/// The rows of a large widget, on the sheet along its foot. The sheet is as tall as its rows, and
/// the drawing takes the rest.
struct WidgetFootSheet<Rows: View>: View {
  let frame: WidgetFrame
  let top: Double
  @ViewBuilder var rows: () -> Rows
  var body: some View {
    VStack(spacing: 0) { rows() }
      .padding(.horizontal, frame(16)).padding(.top, frame(5)).padding(.bottom, frame(9))
      .frame(width: frame.size.width, height: frame.size.height - frame(top))
      .foregroundStyle(frame.plain ? .white : Color(art: .ink))
      .background(
        frame.plain ? Color.white.opacity(0.16) : WidgetSheet.paper,
        in: UnevenRoundedRectangle(
          topLeadingRadius: 22, topTrailingRadius: 22, style: .continuous))
      .offset(y: frame(top))
  }
}
