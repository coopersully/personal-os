import Foundation

// The drawings on nohmi's widgets, as plain shapes. Foundation only, so the arithmetic is tested in
// the Mac package and both widget bundles draw the same thing (WidgetPicture.swift paints it).
// docs/design/pictures.md is the contract: every shape stands for something real, and a value nohmi
// doesn't have leaves its shape out. Each drawing is made for a widget 170 points tall; the painter
// scales it to the widget's real height.

struct ArtPoint: Equatable {
  var x: Double
  var y: Double
  init(_ x: Double, _ y: Double) { (self.x, self.y) = (x, y) }
}

struct ArtColor: Equatable {
  var hex: UInt32
  var alpha: Double
  init(_ hex: UInt32, _ alpha: Double = 1) { (self.hex, self.alpha) = (hex, alpha) }
  static let white = ArtColor(0xffffff)
  static let ink = ArtColor(0x202024)
  static let gold = ArtColor(0xffd98a)
  static let sun = ArtColor(0xffb62e)
  func faded(_ alpha: Double) -> ArtColor { ArtColor(hex, self.alpha * alpha) }
  static func mix(_ a: UInt32, _ b: UInt32, _ share: Double) -> ArtColor {
    let channel = { (shift: UInt32) -> UInt32 in
      let from = Double((a >> shift) & 0xff)
      let to = Double((b >> shift) & 0xff)
      return UInt32((from + (to - from) * min(1, max(0, share))).rounded()) << shift
    }
    return ArtColor(channel(16) | channel(8) | channel(0))
  }
}

struct ArtPath: Equatable {
  enum Step: Equatable {
    case move(ArtPoint)
    case line(ArtPoint)
    case curve(ArtPoint, ArtPoint, ArtPoint)
    case close
  }
  var steps: [Step] = []

  static func lines(_ points: [ArtPoint], closed: Bool = false) -> ArtPath {
    var path = ArtPath()
    for (index, point) in points.enumerated() {
      path.steps.append(index == 0 ? .move(point) : .line(point))
    }
    if closed { path.steps.append(.close) }
    return path
  }
  static func rect(_ x: Double, _ y: Double, _ w: Double, _ h: Double, radius: Double = 0)
    -> ArtPath
  {
    let r = max(0, min(radius, min(w, h) / 2))
    guard r > 0 else {
      return lines(
        [ArtPoint(x, y), ArtPoint(x + w, y), ArtPoint(x + w, y + h), ArtPoint(x, y + h)],
        closed: true)
    }
    let k = r * 0.4477
    return ArtPath(steps: [
      .move(ArtPoint(x + r, y)), .line(ArtPoint(x + w - r, y)),
      .curve(ArtPoint(x + w - k, y), ArtPoint(x + w, y + k), ArtPoint(x + w, y + r)),
      .line(ArtPoint(x + w, y + h - r)),
      .curve(
        ArtPoint(x + w, y + h - k), ArtPoint(x + w - k, y + h), ArtPoint(x + w - r, y + h)),
      .line(ArtPoint(x + r, y + h)),
      .curve(ArtPoint(x + k, y + h), ArtPoint(x, y + h - k), ArtPoint(x, y + h - r)),
      .line(ArtPoint(x, y + r)),
      .curve(ArtPoint(x, y + k), ArtPoint(x + k, y), ArtPoint(x + r, y)), .close,
    ])
  }
  static func circle(_ x: Double, _ y: Double, _ r: Double) -> ArtPath {
    rect(x - r, y - r, r * 2, r * 2, radius: r)
  }
  /// Turned clockwise around a point, in degrees.
  func rotated(_ degrees: Double, around center: ArtPoint) -> ArtPath {
    let a = degrees * .pi / 180
    return map { p in
      let (dx, dy) = (p.x - center.x, p.y - center.y)
      return ArtPoint(
        center.x + dx * cos(a) - dy * sin(a), center.y + dx * sin(a) + dy * cos(a))
    }
  }
  func map(_ change: (ArtPoint) -> ArtPoint) -> ArtPath {
    ArtPath(
      steps: steps.map { step in
        switch step {
        case .move(let p): return .move(change(p))
        case .line(let p): return .line(change(p))
        case .curve(let a, let b, let c): return .curve(change(a), change(b), change(c))
        case .close: return .close
        }
      })
  }
}

struct ArtMark: Equatable {
  struct Stop: Equatable {
    var at: Double
    var color: ArtColor
    init(_ at: Double, _ color: ArtColor) { (self.at, self.color) = (at, color) }
  }
  enum Paint: Equatable {
    case color(ArtColor)
    case gradient([Stop], from: ArtPoint, to: ArtPoint)
  }
  struct Line: Equatable {
    var width: Double
    var dash: [Double] = []
  }
  struct Text: Equatable {
    enum Anchor: Equatable { case leading, center }
    var value: String
    /// The baseline, at the leading edge or the middle.
    var at: ArtPoint
    var size: Double
    var bold = true
    var anchor = Anchor.leading
    /// The widest it may be before it is cut short.
    var width: Double? = nil
  }
  enum Shape: Equatable {
    case fill(ArtPath)
    case stroke(ArtPath, Line)
    case text(Text)
  }
  var shape: Shape
  var paint: Paint
  /// Drawn only inside this shape.
  var clip: ArtPath? = nil
  /// Fades in from clear at the first height to full at the second.
  var fade: ClosedRange<Double>? = nil

  static func fill(_ path: ArtPath, _ color: ArtColor) -> ArtMark {
    ArtMark(shape: .fill(path), paint: .color(color))
  }
  static func stroke(_ path: ArtPath, _ color: ArtColor, _ width: Double, dash: [Double] = [])
    -> ArtMark
  {
    ArtMark(shape: .stroke(path, Line(width: width, dash: dash)), paint: .color(color))
  }
  static func dot(_ x: Double, _ y: Double, _ r: Double, _ color: ArtColor) -> ArtMark {
    fill(.circle(x, y, r), color)
  }
  static func text(
    _ value: String, _ x: Double, _ y: Double, _ size: Double, _ color: ArtColor = .white,
    bold: Bool = true, anchor: Text.Anchor = .center, width: Double? = nil
  ) -> ArtMark {
    ArtMark(
      shape: .text(
        Text(
          value: value, at: ArtPoint(x, y), size: size, bold: bold, anchor: anchor, width: width)),
      paint: .color(color))
  }
}

/// The part of a widget a drawing may use, in its own units.
struct ArtCanvas: Equatable {
  var width: Double
  var height: Double = WidgetArt.height
  /// How much of its foot runs on under a sheet. A sky fills it; nothing worth seeing stands in it.
  var covered = 0.0
  var floor: Double { height - covered }
  /// How far a sky or a slope runs on past its right edge, under a sheet's round corners.
  var beside = 0.0
  /// More room than a small or medium widget has.
  var isTall: Bool { height > 200 }
}

enum WidgetArt {
  static let height = 170.0

  static func sun(_ x: Double, _ y: Double, _ r: Double = 13, _ color: ArtColor = .gold)
    -> [ArtMark]
  {
    [
      .dot(x, y, r * 2.9, color.faded(0.16)), .dot(x, y, r * 1.8, color.faded(0.3)),
      .dot(x, y, r, color),
    ]
  }

  // MARK: Finances

  struct Bill: Equatable {
    /// Days from today.
    var day: Int
    var cents: Int
  }

  struct Hill: Equatable {
    var start: ArtPoint
    var dots: [ArtPoint]
    var sun: ArtPoint
    /// What must stay, drawn only when the money goes below it.
    var keep: Double?
  }

  /// Money from today to payday. Left to spend is what remains after every bill, so the hill ends
  /// there and is built back from it, as on the Overview page (runway.ts).
  static func hill(_ c: ArtCanvas, days: Int, leftCents: Int, bills: [Bill], top: Double = 88)
    -> Hill?
  {
    guard days > 0 else { return nil }
    let due = bills.filter { $0.day >= 0 && $0.day <= days && $0.cents > 0 }.sorted {
      $0.day < $1.day
    }
    let start = leftCents + due.reduce(0) { $0 + $1.cents }
    let high = Double(max(0, start))
    let low = Double(max(0, -min(start, leftCents)))
    let foot = min(c.height, c.floor + 12)
    let deepest = foot - 20
    let ground =
      low > 0
      ? min(deepest - 14, max(top + 12, top + (deepest - top) * high / (high + low)))
      : foot - 14
    let scale = min(
      high > 0 ? (ground - top) / high : .infinity, low > 0 ? (deepest - ground) / low : .infinity)
    func y(_ cents: Int) -> Double { cents == 0 ? ground : ground - Double(cents) * scale }

    let sunX = c.width - 24
    let last = sunX - 24
    let step = min(11, (last - 34) / Double(max(1, due.count)))
    var cents = start
    var dots: [ArtPoint] = []
    for (index, bill) in due.enumerated() {
      cents -= bill.cents
      let real = 18 + Double(bill.day) * (sunX - 18) / Double(days)
      let latest = last - Double(due.count - 1 - index) * step
      dots.append(ArtPoint(min(latest, max(real, (dots.last?.x ?? 23) + step)), y(cents)))
    }
    return Hill(
      start: ArtPoint(18, y(start)), dots: dots, sun: ArtPoint(sunX, foot - 22),
      keep: low > 0 ? ground : nil)
  }

  static func draw(_ hill: Hill, _ c: ArtCanvas) -> [ArtMark] {
    let color = hill.keep == nil ? ArtColor(0xc9f5d9) : ArtColor(0xffe0b0)
    var line = ArtPath(steps: [.move(ArtPoint(0, hill.start.y)), .line(hill.start)])
    var from = hill.start
    for dot in hill.dots {
      let begin = ArtPoint(max(from.x, dot.x - 44), from.y)
      let middle = (begin.x + dot.x) / 2
      line.steps += [
        .line(begin), .curve(ArtPoint(middle, begin.y), ArtPoint(middle, dot.y), dot),
      ]
      from = dot
    }
    line.steps.append(.line(ArtPoint(c.width + c.beside, from.y)))
    var area = line
    area.steps += [.line(ArtPoint(c.width + c.beside, c.height)), .line(ArtPoint(0, c.height)), .close]
    var marks = sun(hill.sun.x, hill.sun.y)
    marks.append(
      ArtMark(
        shape: .fill(area),
        paint: .gradient(
          [.init(0, color.faded(0.34)), .init(1, color.faded(0.12))], from: ArtPoint(0, 0),
          to: ArtPoint(c.width, 0))))
    if let keep = hill.keep {
      marks.append(
        .stroke(.lines([ArtPoint(0, keep), ArtPoint(c.width + c.beside, keep)]), .white.faded(0.75), 2,
          dash: [0.1, 7]))
    }
    marks.append(.stroke(line, color, 3.2))
    marks += hill.dots.map { .dot($0.x, $0.y, hill.dots.count > 8 ? 3.4 : 4.6, .white) }
    marks.append(.dot(hill.start.x, hill.start.y, 6.5, .white))
    return marks
  }

  /// One dot for each day until payday, with the next bill standing on its day. A wait longer than
  /// a month is a dotted line instead, because its dots could not be counted.
  static func days(
    _ c: ArtCanvas, untilPayday payday: Int?, bill: Int? = nil,
    paper: ArtColor = ArtColor(0x0e4252)
  ) -> [ArtMark] {
    let y = c.floor - 44
    let total = max(payday ?? 0, bill ?? 0)
    let left = 18.0
    let right = c.width - 34
    let x = { (day: Int) in left + (right - left) * Double(day) / Double(max(1, total)) }
    var marks: [ArtMark] = []
    if total > 31 {
      marks.append(
        .stroke(.lines([ArtPoint(left, y), ArtPoint(right, y)]), .white.faded(0.55), 3,
          dash: [0.1, 8]))
    } else if total > 1 {
      let r = min(3, max(1.4, (right - left) / Double(total) * 0.3))
      marks += (1..<total).map { .dot(x($0), y, r, .white.faded(0.55)) }
    }
    marks.append(.dot(left, y, 6.5, .white))
    if let payday, payday > 0 { marks += sun(x(payday), y, 12) }
    if let bill {
      let at = x(max(0, bill))
      let card = min(max(at, 27), c.width - 27)
      marks += [
        .stroke(.lines([ArtPoint(at, y - 6), ArtPoint(at, y - 16)]), .white.faded(0.7), 1.5),
        .fill(.rect(card - 19, y - 42, 38, 27, radius: 6), .white),
        .stroke(.lines([ArtPoint(card - 12, y - 33), ArtPoint(card + 12, y - 33)]), paper, 2.4),
        .stroke(.lines([ArtPoint(card - 12, y - 25), ArtPoint(card + 2, y - 25)]), paper, 2.4),
        .dot(at, y, 5, .white),
      ]
    }
    return marks
  }

  /// A paycheck that is due and hasn't shown up: the sun is only an outline.
  static func waitingForPay(_ c: ArtCanvas) -> [ArtMark] {
    [
      .dot(18, c.floor - 44, 6.5, .white),
      .stroke(.circle(c.width - 34, c.floor - 44, 13), .gold, 2.4, dash: [3, 5]),
    ]
  }

  /// nohmi can't tell: two banks of fog, a path that breaks off and an open question.
  static func fog(_ c: ArtCanvas) -> [ArtMark] {
    let (w, h) = (c.width, min(c.height, c.floor + 12))
    func bank(_ y: [Double], _ x: [Double], _ alpha: Double) -> ArtMark {
      .fill(
        ArtPath(steps: [
          .move(ArtPoint(0, h - y[0])),
          .curve(
            ArtPoint(w * x[0], h - y[1]), ArtPoint(w * x[1], h - y[2]),
            ArtPoint(w * x[2], h - y[3])),
          .curve(
            ArtPoint(w * (2 * x[2] - x[1]), h - (2 * y[3] - y[2])), ArtPoint(w * x[3], h - y[4]),
            ArtPoint(w, h - y[5])),
          .line(ArtPoint(w, h)), .line(ArtPoint(0, h)), .close,
        ]), .white.faded(alpha))
    }
    let known = ArtPoint(w * 0.34, h - 60)
    return [
      bank([68, 74, 48, 54, 76, 62], [0.15, 0.28, 0.44, 0.77], 0.09),
      bank([42, 56, 28, 40, 52, 38], [0.2, 0.36, 0.56, 0.85], 0.12),
      .stroke(.lines([ArtPoint(18, h - 66), known]), .white, 3),
      .stroke(
        ArtPath(steps: [
          .move(known),
          .curve(
            ArtPoint(w * 0.5, h - 56), ArtPoint(w * 0.6, h - 52), ArtPoint(w - 46, h - 52)),
        ]), .white, 3, dash: [0.1, 8]),
      .dot(18, h - 66, 6.5, .white),
      .stroke(.circle(w - 28, h - 52, 14), .white, 2, dash: [3, 5]),
      .text("?", w - 28, h - 47, 14),
    ]
  }

  /// Spending as water that rises to the share that is spent. Amber means almost gone or over.
  static func water(_ share: Double, x: Double, y top: Double, width: Double, height: Double,
    radius: Double = 0, tight: Bool = false) -> [ArtMark]
  {
    let colors: [UInt32] =
      tight
      ? [0xffc46b, 0xd98324, 0xab5a14, 0x8a4a10] : [0x3fe29a, 0x0fa06b, 0x12875a, 0x06734c]
    let full = min(1, max(0, share))
    let bottom = top + height
    // An empty tank shows no water, and a full one covers its own waves.
    let surface = full >= 1 ? top - 26 : bottom - (height - 8) * full
    let clip = ArtPath.rect(x, top, width, height, radius: radius)
    let k = width / 390
    let a = max(0.35, k)
    func p(_ px: Double, _ py: Double) -> ArtPoint { ArtPoint(x + px * k, surface + py * a) }
    func body(_ start: Double, _ curves: [[Double]], _ paint: ArtMark.Paint) -> ArtMark {
      var steps: [ArtPath.Step] = [.move(p(0, start))]
      steps += curves.map { .curve(p($0[0], $0[1]), p($0[2], $0[3]), p($0[4], $0[5])) }
      steps += [.line(ArtPoint(x + width, bottom)), .line(ArtPoint(x, bottom)), .close]
      return ArtMark(shape: .fill(ArtPath(steps: steps)), paint: paint, clip: clip)
    }
    let down = { (from: UInt32, to: UInt32, alpha: Double) in
      ArtMark.Paint.gradient(
        [.init(0, ArtColor(from, alpha)), .init(1, ArtColor(to, alpha))],
        from: ArtPoint(0, max(top, surface)), to: ArtPoint(0, bottom))
    }
    var marks: [ArtMark] = radius > 0 ? [.fill(clip, .white.faded(0.13))] : []
    guard full > 0 else { return marks }
    marks += [
      body(
        -6,
        [
          [60, -26, 110, -16, 165, -2], [220, 12, 275, 14, 325, -4], [350, -13, 375, -16, 390, -12],
        ], .color(ArtColor(colors[0], 0.25))),
      body(
        8,
        [[50, -8, 90, -6, 140, 6], [190, 18, 250, 18, 300, 4], [335, -6, 370, -6, 390, 2]],
        down(colors[0], colors[1], 0.9)),
      body(
        20, [[70, 32, 120, 12, 190, 14], [260, 16, 320, 32, 390, 16]],
        down(colors[2], colors[3], 1)),
    ]
    return marks
  }

  /// How far up a goal is. Without a target there is a mountain and a flag, and no one on the way.
  static func summit(_ c: ArtCanvas, share: Double?) -> [ArtMark] {
    let (w, h) = (c.width, min(c.height, c.floor + 12))
    // The mountain grows with the widget, and keeps its shape.
    let k = max(1, min(w, h) / height)
    let top = ArtPoint(w * 0.72, h - 78 * k)
    let trail = [
      ArtPoint(14, h - 22 * k), ArtPoint(w * 0.34, h - 34 * k), ArtPoint(w * 0.52, h - 52 * k), top,
    ]
    var marks: [ArtMark] = [
      .fill(
        .lines(
          [
            ArtPoint(0, h), ArtPoint(w * 0.2, h - 44 * k), ArtPoint(w * 0.32, h - 30 * k), top,
            ArtPoint(w, h - 50 * k), ArtPoint(w, h),
          ], closed: true), .white.faded(0.14)),
      .fill(
        .lines(
          [ArtPoint(0, h - 16 * k)] + trail.dropFirst()
            + [ArtPoint(w, h - 34 * k), ArtPoint(w, h), ArtPoint(0, h)], closed: true),
        ArtColor(0x3a2300, 0.45)),
      .stroke(.lines(trail), .white, 3, dash: [0.1, 8]),
      .fill(
        .lines(
          [
            ArtPoint(top.x, top.y - 20), ArtPoint(top.x + 15, top.y - 20),
            ArtPoint(top.x + 11, top.y - 15), ArtPoint(top.x + 15, top.y - 10),
            ArtPoint(top.x, top.y - 10),
          ], closed: true), .white),
      .stroke(.lines([top, ArtPoint(top.x, top.y - 20)]), .white, 2.4),
    ]
    guard let share else { return marks }
    let behind = walked(trail, share: share)
    if behind.count > 1 { marks.append(.stroke(.lines(behind), .gold, 4)) }
    if let you = behind.last {
      marks += [.dot(you.x, you.y, 13, .gold.faded(0.35)), .dot(you.x, you.y, 7, .gold)]
    }
    return marks
  }

  /// The first share of a path, 0 to 1, ending exactly where that share is reached.
  static func walked(_ points: [ArtPoint], share: Double) -> [ArtPoint] {
    guard let first = points.first else { return [] }
    let lengths = zip(points, points.dropFirst()).map { hypot($1.x - $0.x, $1.y - $0.y) }
    var left = min(1, max(0, share)) * lengths.reduce(0, +)
    var result = [first]
    for (index, length) in lengths.enumerated() where left > 0 {
      let (a, b) = (points[index], points[index + 1])
      let part = length > 0 ? min(1, left / length) : 1
      result.append(ArtPoint(a.x + (b.x - a.x) * part, a.y + (b.y - a.y) * part))
      left -= length
    }
    return result
  }

  /// The charge a question is about.
  static func receipt(x: Double, y: Double) -> [ArtMark] {
    let foot = (0...8).map { ArtPoint(x + 64 - Double($0) * 8, y + ($0 % 2 == 0 ? 78 : 71)) }
    let paper = ArtColor(0x17603f)
    return [
      .fill(.rect(x, y, 64, 40, radius: 8), .white),
      .fill(.lines([ArtPoint(x, y + 20), ArtPoint(x + 64, y + 20)] + foot, closed: true), .white),
      .stroke(.lines([ArtPoint(x + 12, y + 18), ArtPoint(x + 52, y + 18)]), paper, 3),
      .stroke(.lines([ArtPoint(x + 12, y + 31), ArtPoint(x + 38, y + 31)]), paper, 3),
      .stroke(.lines([ArtPoint(x + 12, y + 52), ArtPoint(x + 30, y + 52)]), paper, 4.5),
    ]
  }

  // MARK: Mail

  static func rings(_ x: Double, _ y: Double, _ scale: Double = 1) -> [ArtMark] {
    [(94, 0.1), (74, 0.13), (54, 0.18)].map { r, alpha in
      .dot(x, y, r * scale, ArtColor(0xff7fae, alpha))
    }
  }

  /// A letter standing out of its envelope, whose mouth is at `y`. Pages behind it are the other
  /// people waiting: one for one more, two for more than that.
  static func letter(
    x: Double, y: Double, width w: Double, bottom: Double, others: Int, initial: String,
    color: ArtColor, name: String? = nil, subject: String? = nil
  ) -> [ArtMark] {
    let middle = x + w / 2
    let flap = w * 0.27
    let page = ArtPath.rect(x + w * 0.06, y - w * 0.36, w * 0.88, w * 0.66, radius: 8)
    let turn = ArtPoint(middle, y + 20)
    var marks: [ArtMark] = [
      .fill(
        .lines(
          [
            ArtPoint(x, y), ArtPoint(middle, y - flap), ArtPoint(x + w, y),
            ArtPoint(x + w, bottom), ArtPoint(x, bottom),
          ], closed: true), ArtColor(0x7c0338))
    ]
    if others > 1 { marks.append(.fill(page.rotated(5, around: turn), ArtColor(0xf3b3cb))) }
    if others > 0 { marks.append(.fill(page.rotated(-4, around: turn), ArtColor(0xffdbe7))) }
    let r = w * 0.095
    let at = ArtPoint(x + w * 0.06 + r + 7, y - w * 0.36 + r + 7)
    marks += [
      .fill(page, .white), .dot(at.x, at.y, r, color),
      .text(initial, at.x, at.y + r * 0.36, r * 1.05),
    ]
    let words = at.x + r + 7
    if let name {
      let room = x + w * 0.94 - words - 8
      marks.append(
        .text(name, words, at.y - 1, 12.5, .ink, anchor: .leading, width: room))
      if let subject {
        marks.append(
          .text(
            subject, words, at.y + 13, 11, ArtColor(0x5b5b61), bold: false, anchor: .leading,
            width: room))
      }
    } else {
      marks += [
        .stroke(
          .lines([ArtPoint(words, at.y - 4), ArtPoint(words + w * 0.38, at.y - 4)]),
          ArtColor(0xd9c5ce), 4),
        .stroke(
          .lines([ArtPoint(words, at.y + 5), ArtPoint(words + w * 0.26, at.y + 5)]),
          ArtColor(0xd9c5ce), 4),
      ]
    }
    let front = [ArtPoint(x, y + 2), ArtPoint(middle, y + flap), ArtPoint(x + w, y + 2)]
    return marks + [
      .fill(
        .lines(front + [ArtPoint(x + w, bottom), ArtPoint(x, bottom)], closed: true),
        ArtColor(0xffd3e2)),
      .stroke(.lines(front), .white, 1.6),
    ]
  }

  /// A closed envelope: nobody is waiting.
  static func envelope(x: Double, y: Double, width w: Double) -> [ArtMark] {
    let fold = ArtColor(0xf3b3cb)
    let flap = ArtPath(steps: [
      .move(ArtPoint(x + 2, y + 3)),
      .curve(ArtPoint(x + 4, y), ArtPoint(x + 6, y), ArtPoint(x + 9, y)),
      .line(ArtPoint(x + w - 9, y)),
      .curve(ArtPoint(x + w - 6, y), ArtPoint(x + w - 4, y), ArtPoint(x + w - 2, y + 3)),
      .line(ArtPoint(x + w / 2 + 5, y + w * 0.36)),
      .curve(
        ArtPoint(x + w / 2 + 2, y + w * 0.387), ArtPoint(x + w / 2 - 2, y + w * 0.387),
        ArtPoint(x + w / 2 - 5, y + w * 0.36)), .close,
    ])
    return [
      .fill(.rect(x, y, w, w * 0.7, radius: 10), ArtColor(0xffd3e2)),
      .stroke(
        .lines([ArtPoint(x + 3, y + w * 0.66), ArtPoint(x + w * 0.38, y + w * 0.33)]), fold, 1.6),
      .stroke(
        .lines([ArtPoint(x + w - 3, y + w * 0.66), ArtPoint(x + w * 0.62, y + w * 0.33)]), fold,
        1.6),
      .fill(flap, ArtColor(0xffe6ee)), .stroke(flap, .white, 1.6),
    ]
  }

  /// A stamp, for someone who has never written before.
  static func stamp(x: Double, y: Double, initial: String, color: ArtColor) -> [ArtMark] {
    [
      .fill(.rect(x, y, 30, 34, radius: 4), .white), .text(initial, x + 15, y + 22, 15, color),
    ]
  }

  /// How long a letter has been out: one dot for each day. Past twelve the dots stay the same and
  /// the words carry the number.
  static func flight(_ c: ArtCanvas, days: Int) -> [ArtMark] {
    let steps = max(1, min(12, days))
    let run = c.width - 78
    let points = (0...steps).map { index -> ArtPoint in
      let share = Double(index) / Double(steps)
      return ArtPoint(24 + run * share, c.floor - 20 - 39 * sin(.pi * share * 0.55))
    }
    let end = points[steps]
    let turn = ArtPoint(end.x, end.y - 14)
    let fold = ArtPath.lines([
      ArtPoint(end.x + 4, end.y - 8), ArtPoint(end.x + 23, end.y + 5),
      ArtPoint(end.x + 42, end.y - 8),
    ])
    return [.dot(points[0].x, points[0].y, 6.5, .white)]
      + points.dropFirst().dropLast().map { .dot($0.x, $0.y, 3.4, .white.faded(0.75)) }
      + [
        .fill(
          ArtPath.rect(end.x, end.y - 14, 46, 32, radius: 6).rotated(-10, around: turn), .white),
        .stroke(fold.rotated(-10, around: turn), ArtColor(0xd4005a), 2.4),
      ]
  }

  // MARK: Calendar

  struct Bar: Equatable {
    /// Hours into the day; a bar can start before the drawing and end after it.
    var start: Double
    var end: Double
    /// False for an event that holds no time of yours: someone else's, or one marked free.
    var yours = true
  }

  struct DaySky: Equatable {
    var from: Double
    var to: Double
    var now: Double
    var bars: [Bar]
    var free: [Bar] = []
    /// Where the sky starts to appear.
    var top: Double
    /// How far the bars start above the foot of the drawing.
    var barLift: Double
    var barHeight: Double
    /// Without its own sky the drawing is all light: a tinted or colorless widget.
    var plain = false
  }

  /// The sky's color at an hour, the same stops as Calendar's page (day-sky.ts).
  static let skyStops: [(Double, UInt32)] = [
    (0, 0x15234a), (4.5, 0x15234a), (5.25, 0x7f66a0), (7, 0xf3b99a), (9.25, 0xa9cfe8),
    (15, 0xcbe5f4), (18, 0xf6c48d), (19.75, 0x7f66a0), (22.5, 0x15234a), (24, 0x15234a),
  ]
  static func skyColor(_ hour: Double) -> ArtColor {
    let at = min(24, max(0, hour))
    guard let next = skyStops.firstIndex(where: { $0.0 >= at }), next > 0 else {
      return ArtColor(skyStops[0].1)
    }
    let (a, b) = (skyStops[next - 1], skyStops[next])
    return .mix(a.1, b.1, (at - a.0) / (b.0 - a.0))
  }

  static func daySky(_ d: DaySky, _ c: ArtCanvas) -> [ArtMark] {
    let (w, h) = (c.width, c.height)
    let barTop = c.floor - d.barLift
    let span = max(1, d.to - d.from)
    func x(_ hour: Double) -> Double { (hour - d.from) / span * w }
    let horizon = barTop - 14
    func arc(_ hour: Double) -> Double {
      horizon - (horizon - d.top - 34) * sin(min(1, max(0, (hour - 6.5) / 12.5)) * .pi)
    }
    let ink: ArtColor = d.plain ? .white : .ink
    var marks: [ArtMark] = []
    if !d.plain {
      let hours = [d.from] + skyStops.map(\.0).filter { $0 > d.from && $0 < d.to } + [d.to]
      marks.append(
        ArtMark(
          shape: .fill(.rect(0, d.top, w + c.beside, h - d.top)),
          paint: .gradient(
            hours.map { .init(($0 - d.from) / span, skyColor($0)) }, from: ArtPoint(0, 0),
            to: ArtPoint(w, 0)), fade: d.top...(d.top + (h - d.top) * 0.45)))
    }
    let (rise, set) = (max(d.from, 6.5), min(d.to, 19))
    if set > rise {
      let points = (0...24).map { step -> ArtPoint in
        let hour = rise + (set - rise) * Double(step) / 24
        return ArtPoint(x(hour), arc(hour))
      }
      marks.append(.stroke(.lines(points), ink.faded(0.32), 1.8, dash: [0.1, 7]))
    }
    func block(_ bar: Bar, _ color: ArtColor) -> ArtMark? {
      let (start, end) = (max(0, x(bar.start)), min(w, x(bar.end)))
      guard end > start else { return nil }
      let width = max(6, end - start - 2)
      return .fill(
        .rect(start + 1, barTop, width, d.barHeight, radius: min(8, max(3, width / 2.5))), color)
    }
    marks += d.free.compactMap { block($0, .white.faded(d.plain ? 0.28 : 0.6)) }
    for free in d.free {
      let (start, end) = (max(0, x(free.start)), min(w, x(free.end)))
      if end - start >= 44 {
        marks.append(
          .text("Free", (start + end) / 2, barTop + d.barHeight / 2 + 4.5, 12, ink))
      }
    }
    // Your own events last, so one that overlaps someone else's stays whole.
    let blue = d.plain ? ArtColor.white : ArtColor(0x005be6)
    marks += d.bars.filter { !$0.yours }.compactMap { block($0, blue.faded(0.4)) }
    marks += d.bars.filter(\.yours).compactMap { block($0, blue) }
    if d.now >= d.from, d.now <= d.to {
      let at = ArtPoint(min(w - 12, max(12, x(d.now))), arc(d.now))
      marks.append(
        .stroke(
          .lines([ArtPoint(at.x, at.y + 14), ArtPoint(at.x, barTop + d.barHeight + 4)]), ink, 1.8,
          dash: [2, 4]))
      let up = d.now >= 6.5 && d.now <= 19
      marks += [
        .dot(at.x, at.y, 19, .white.faded(0.45)),
        .dot(at.x, at.y, 10.5, up ? .sun : ArtColor(0xffe9b0)),
      ]
    }
    for hour in hourMarks(from: d.from, to: d.to) where x(hour) > 14 && x(hour) < w - 14 {
      let light = d.plain || hour <= 7 || hour >= 19
      let clock = Int(hour)
      marks.append(
        .text(
          clock == 12 ? "Noon" : "\(clock % 12 == 0 ? 12 : clock % 12)", x(hour), c.floor - 12, 11.5,
          light ? .white : .ink))
    }
    return marks
  }

  /// Hours to name under the bars: every hour of a short stretch, every third of a day.
  static func hourMarks(from: Double, to: Double) -> [Double] {
    let every = to - from <= 6 ? 1.0 : to - from <= 11 ? 2 : 3
    return stride(from: (from / every).rounded(.up) * every, to: to, by: every).map { $0 }
  }

  // MARK: Today

  /// The sun where the day is now, over what is still to come.
  static func dayArc(
    _ c: ArtCanvas, now: Double, bars: [Bar], ink: ArtColor, night: Bool, plain: Bool = false,
    muted: Bool = false
  ) -> [ArtMark] {
    let (w, h) = (c.width, min(c.height, c.floor + 12))
    let (from, to) = (6.0, 22.0)
    func x(_ hour: Double) -> Double { 16 + (min(to, max(from, hour)) - from) / (to - from) * (w - 32) }
    func y(_ hour: Double) -> Double {
      // Lower beside a sheet, where the words take more lines.
      h - 32 - (w < 160 ? 30 : h > 200 ? 90 : 50) * sin(.pi * min(1, max(0, (hour - 6) / 14)))
    }
    var marks: [ArtMark] = []
    if night {
      marks += [(30, 92, 1.3), (70, 104, 1), (110, 88, 1.4), (52, 124, 1.1), (96, 130, 1.2)].map {
        .dot($0.0 / 170 * w, $0.1, $0.2, .white.faded(0.7))
      }
    }
    marks.append(
      .stroke(
        .lines((0...28).map { ArtPoint(x(6 + Double($0) / 2), y(6 + Double($0) / 2)) }),
        ink.faded(0.36), 1.8, dash: [0.1, 7]))
    if night {
      marks.append(.dot(w - 34, h - 68, 11, ArtColor(0xffe9b0)))
    } else {
      marks += [
        .dot(x(now), y(now), 19, .white.faded(muted ? 0.2 : 0.45)),
        .dot(x(now), y(now), 10.5, muted ? ArtColor(0xdfe4e8) : .sun),
      ]
    }
    let blue = plain || night ? ArtColor.white : ArtColor(0x005be6)
    return marks
      + bars.filter { $0.end > from && $0.start < to }.map {
        .fill(
          .rect(x($0.start), h - 22, max(8, x($0.end) - x($0.start)), 32, radius: 5),
          blue.faded($0.yours ? 1 : 0.4))
      }
  }

  // MARK: Tasks

  struct Stones: Equatable {
    enum State: Equatable { case done, next, open }
    /// How many items each stone stands for.
    var each: Int
    var states: [State]
  }

  /// Today's items, finished ones first and then the next one, as on the Tasks page
  /// (picture-logic.ts). A stone is solid only when everything it stands for is finished.
  static func stones(done: Int, open: Int, limit: Int = 12) -> Stones {
    let total = max(0, done) + max(0, open)
    let each = max(1, Int((Double(total) / Double(limit)).rounded(.up)))
    let count = Int((Double(total) / Double(each)).rounded(.up))
    let solid = open <= 0 ? count : max(0, done) / each
    return Stones(
      each: each, states: (0..<count).map { $0 < solid ? .done : $0 == solid ? .next : .open })
  }

  static func arch(
    _ stones: Stones, center: ArtPoint, radius: Double, stone: Double, lift: Double = 0.2,
    check: ArtColor = ArtColor(0x4318a0), next: ArtColor = .gold
  ) -> [ArtMark] {
    let count = stones.states.count
    let start = max(lift, .pi / (2 * Double(max(1, count))))
    let step = count > 1 ? (.pi - 2 * start) / Double(count - 1) : 0
    let r = count > 1 ? min(stone, radius * step * 0.4) : stone
    return stones.states.enumerated().flatMap { index, state -> [ArtMark] in
      let angle = .pi - start - Double(index) * step
      let (x, y) = (center.x + radius * cos(angle), center.y - radius * sin(angle))
      switch state {
      case .done:
        return [
          .dot(x, y, r, .white),
          .stroke(
            .lines([
              ArtPoint(x - r * 0.38, y), ArtPoint(x - r * 0.09, y + r * 0.29),
              ArtPoint(x + r * 0.39, y - r * 0.28),
            ]), check, max(1.4, r * 0.2)),
        ]
      case .next: return [.dot(x, y, r * 1.9, next.faded(0.22)), .dot(x, y, r * 1.18, next)]
      case .open:
        return [.stroke(.circle(x, y, r), .white.faded(0.7), 1.7, dash: [2.5, 4.5])]
      }
    }
  }
}
