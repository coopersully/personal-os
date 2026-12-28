import Foundation

// Drawings that came with the widgets for Habits, Notes and all of nohmi, beside those in
// WidgetArt.swift. The same rules hold: every shape stands for something real.

extension WidgetArt {
  // MARK: Habits

  struct DayStone: Equatable {
    var letter: String
    /// How many of the habits were done that day, 0 to 1.
    var share: Double
    var isToday = false
    var isAhead = false
  }

  /// The week as seven stones across water, each as full as its day was.
  static func week(_ stones: [DayStone], _ c: ArtCanvas) -> [ArtMark] {
    guard !stones.isEmpty else { return [] }
    let step = (c.width - 24) / Double(stones.count)
    let r = min(step * 0.41, 21)
    let letters = r > 14 ? 12.5 : 10.5
    let y = c.floor - max(46, r + letters + 22) - (c.height > 260 ? (c.height - 260) / 2 : 0)
    return stones.enumerated().flatMap { index, stone -> [ArtMark] in
      let x = 12 + step * (Double(index) + 0.5)
      // A gentle rise across the week.
      let at = y - 9 * sin(.pi * (Double(index) + 0.5) / Double(stones.count)) * (r / 10)
      var marks: [ArtMark] = []
      if stone.isToday { marks.append(.dot(x, at, r * 1.32, .gold.faded(0.4))) }
      if stone.isAhead {
        marks.append(.stroke(.circle(x, at, r - 1), .white.faded(0.55), 1.6, dash: [2.5, 4.5]))
      } else {
        marks.append(.dot(x, at, r, .white.faded(0.26)))
        let full = min(1, max(0, stone.share))
        if full > 0 {
          // Area, not width, is what the eye compares.
          marks.append(.dot(x, at, r * max(0.3, full.squareRoot()), stone.isToday ? .gold : .white))
        }
        if full >= 1 {
          marks.append(
            .stroke(
              .lines([
                ArtPoint(x - r * 0.38, at), ArtPoint(x - r * 0.09, at + r * 0.29),
                ArtPoint(x + r * 0.39, at - r * 0.28),
              ]), ArtColor(0x4318a0), max(1.4, r * 0.2)))
        }
      }
      marks.append(
        .text(
          stone.letter, x, y + r + letters + 9, letters,
          .white.faded(stone.isToday ? 1 : 0.7), bold: stone.isToday))
      return marks
    }
  }

  // MARK: Notes

  /// How far across each line of a page runs, from the lengths of the note's own lines.
  static func pageLines(_ words: String, limit: Int = 9) -> [Double] {
    let perLine = 34
    return words.components(separatedBy: "\n").flatMap { line -> [Double] in
      let count = line.count
      return stride(from: 0, to: count, by: perLine).map {
        max(0.18, Double(min(perLine, count - $0)) / Double(perLine))
      }
    }.prefix(limit).map { $0 }
  }

  /// A sheet of paper rising from the bottom, with the notes before it behind.
  static func pages(_ c: ArtCanvas, lines: [Double], behind: Int) -> [ArtMark] {
    let tall = c.height > 260
    let top = tall ? c.height * 0.36 : 88.0
    let w = min(c.width * 0.72, tall ? 230 : 190)
    let x = (c.width - w) / 2
    let turn = ArtPoint(c.width / 2, c.height + 40)
    let sheet = ArtPath.rect(x, top, w, c.height - top + 30, radius: 10)
    let (gray, edge) = (ArtColor(0xd8d2c6), ArtColor(0x8a6a35))
    var marks: [ArtMark] = []
    if behind > 1 {
      marks.append(.fill(sheet.rotated(7, around: turn), ArtColor(0xf6e3bd)))
      marks.append(.stroke(sheet.rotated(7, around: turn), edge.faded(0.18), 1))
    }
    if behind > 0 {
      marks.append(.fill(sheet.rotated(-5, around: turn), ArtColor(0xfdf1d8)))
      marks.append(.stroke(sheet.rotated(-5, around: turn), edge.faded(0.18), 1))
    }
    marks += [.fill(sheet, .white), .stroke(sheet, edge.faded(0.2), 1)]
    let gap = tall ? 19.0 : 15.0
    for (index, share) in lines.enumerated() {
      let y = top + 21 + Double(index) * gap
      guard y < c.height - 6 else { break }
      let left = ArtPoint(x + 17, y)
      marks.append(
        .stroke(
          .lines([left, ArtPoint(left.x + (w - 34) * share, y)]),
          index == 0 ? ArtColor(0xc98a2b) : gray, index == 0 ? 5 : 4))
    }
    return marks
  }

  // MARK: All of nohmi

  struct Disc: Equatable {
    var name: String
    /// Nil when it wasn't checked.
    var count: Int?
    var color: ArtColor
  }

  /// A solid disc where something waits, an open one where nothing does, and a broken one where
  /// nohmi couldn't look, each over its name. Two by two, or in one row where there is room.
  static func discs(_ discs: [Disc], _ c: ArtCanvas, ink: ArtColor, plain: Bool) -> [ArtMark] {
    let columns = c.width > 250 ? max(1, discs.count) : 2
    let rows = (discs.count + columns - 1) / columns
    let r = c.isTall ? 24.0 : columns > 2 ? 17 : 12
    let size = c.isTall ? 14.0 : columns > 2 ? 12.5 : 10.5
    let foot = c.isTall ? c.height * 0.62 : c.height - (columns > 2 ? 30 : 13)
    return discs.enumerated().flatMap { index, disc -> [ArtMark] in
      let x = (Double(index % columns) + 0.5) * c.width / Double(columns)
      let name = foot - Double(rows - 1 - index / columns) * 46
      return mark(disc, x: x, y: name - size - 3 - r, r: r, ink: ink, plain: plain) + [
        .text(disc.name, x, name, size, ink, width: c.width / Double(columns) - 8)
      ]
    }
  }

  static func mark(_ disc: Disc, x: Double, y: Double, r: Double, ink: ArtColor, plain: Bool)
    -> [ArtMark]
  {
    guard let count = disc.count else {
      return [.stroke(.circle(x, y, r - 1), ink.faded(0.6), 1.6, dash: [2.5, 4])]
    }
    if count == 0 { return [.stroke(.circle(x, y, r - 1), ink.faded(0.45), 1.8)] }
    return [
      .dot(x, y, r, plain ? .white : disc.color),
      .text("\(min(99, count))", x, y + r * 0.37, r * 1.05, plain ? ArtColor(0) : .white),
    ]
  }

}

extension WidgetArt.Lock {
  private static let cut = ArtColor(0x000000)

  /// Seven days along the foot of a rectangle.
  static func week(_ stones: [WidgetArt.DayStone]) -> [ArtMark] {
    stones.enumerated().flatMap { index, stone -> [ArtMark] in
      let (x, y, r) = (11 + Double(index) * 24, 61.0, 9.5)
      if stone.isAhead { return [.stroke(.circle(x, y, r - 1), .white.faded(0.6), 1.4, dash: [2, 3.5])] }
      let full = min(1, max(0, stone.share))
      return [.stroke(.circle(x, y, r - 0.8), .white, stone.isToday ? 2.4 : 1.2)]
        + (full > 0 ? [.dot(x, y, (r - 2.4) * max(0.35, full.squareRoot()), .white)] : [])
    }
  }

  /// A row of stones, finished ones solid.
  static func row(_ stones: WidgetArt.Stones) -> [ArtMark] {
    let count = stones.states.count
    let step = min(24, 172 / Double(max(1, count)))
    let r = step * 0.4
    return stones.states.enumerated().map { index, state in
      let x = step * (Double(index) + 0.5)
      return state == .done
        ? .dot(x, 61, r, .white) : .stroke(.circle(x, 61, r - 0.8), .white, 1.6)
    }
  }

  /// How much of the budgets is used, as a tank on its side.
  static func tank(_ share: Double) -> [ArtMark] {
    let full = min(1, max(0, share))
    let shape = ArtPath.rect(0, 52, 172, 18, radius: 9)
    return [
      .fill(shape, .white.faded(0.25)),
      ArtMark(
        shape: .fill(.rect(0, 52, 172 * full, 18)), paint: .color(.white), clip: shape),
    ]
  }
  /// The same tank standing up, in a circle.
  static func glass(_ share: Double) -> [ArtMark] {
    let full = min(1, max(0, share))
    let shape = ArtPath.rect(24, 16, 28, 44, radius: 7)
    return [
      ArtMark(
        shape: .fill(.rect(24, 60 - 44 * full, 28, 44 * full)), paint: .color(.white), clip: shape),
      .stroke(shape, .white, 2.4),
    ]
  }

  /// How long a letter has been out: a dot for each day, then the envelope.
  static func flight(days: Int) -> [ArtMark] {
    let steps = max(1, min(12, days))
    let run = 124.0 / Double(steps)
    return [.dot(6, 61, 5.5, .white)]
      + (1..<max(1, steps)).map { .dot(6 + Double($0) * run, 61, 2.4, .white.faded(0.7)) }
      + [
        .fill(.rect(138, 50, 34, 23, radius: 4), .white),
        .stroke(.lines([ArtPoint(141, 53.5), ArtPoint(155, 64), ArtPoint(169, 53.5)]), cut, 2),
      ]
  }

  /// A number over its one word, such as "4 days".
  static func number(_ value: String, _ word: String) -> [ArtMark] {
    [
      .text(value, 38, 43, value.count > 4 ? 19 : value.count > 2 ? 23 : 28, width: 62),
      .text(word, 38, 58, 12, bold: false, width: 54),
    ]
  }

  /// Nothing to count yet.
  static let open: [ArtMark] = [.stroke(.circle(38, 38, 17), .white, 3)]
  /// Couldn't be read: never the mark of a finished day.
  static let unknown: [ArtMark] = open + [.text("?", 38, 46, 22)]

  /// A page, with how much is left to do on it.
  static func page(_ count: Int?) -> [ArtMark] {
    let paper: [ArtMark] = [.fill(.rect(22, 15, 32, 42, radius: 5), .white)]
    if let count {
      return paper + [.text("\(min(99, count))", 38, 43, count > 9 ? 17 : 21, cut)]
    }
    return paper
      + [(27.0, 20.0), (35, 20), (43, 11)].map { y, width in
        .stroke(.lines([ArtPoint(28, y), ArtPoint(28 + width, y)]), cut, 2.6)
      }
  }

  /// Each workspace by its first letter, with how much waits there.
  static func workspaces(_ discs: [WidgetArt.Disc]) -> [ArtMark] {
    discs.enumerated().flatMap { index, disc -> [ArtMark] in
      let x = Double(index) * 43
      return [.text(String(disc.name.prefix(1)), x + 6, 66, 13, .white, bold: false)]
        + WidgetArt.mark(disc, x: x + 25, y: 61, r: 11, ink: .white, plain: true)
    }
  }
  /// The total, over a dot for each workspace: solid where something waits.
  /// Nil is a total nobody could check, which is not zero.
  static func total(_ count: Int?, _ discs: [WidgetArt.Disc]) -> [ArtMark] {
    let start = 38 - Double(discs.count - 1) * 5.5
    return [.text(count.map { "\(min(99, $0))" } ?? "?", 38, 45, 30)]
      + discs.enumerated().map { index, disc in
        let x = start + Double(index) * 11
        return (disc.count ?? 0) > 0
          ? .dot(x, 57, 3.6, .white) : .stroke(.circle(x, 57, 2.9), .white.faded(disc.count == nil ? 0.4 : 0.8), 1.3)
      }
  }
}
