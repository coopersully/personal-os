import Foundation

// The Lock Screen versions of the widget drawings: the same shapes in one color, because iOS draws
// the Lock Screen that way. White is solid, and dark on white is cut out. Foundation only.
// A rectangular drawing sits under two lines of words, on a canvas 172 by 76; a circular one is 76
// across, inside iOS's own circle.

extension WidgetArt {
  enum Lock {
    static let rectangle = ArtCanvas(width: 172, height: 76)
    static let circle = ArtCanvas(width: 76, height: 76)
    private static let cut = ArtColor(0x000000)

    // MARK: Rectangular

    /// One dot for each day until payday, or an outline while the paycheck is late.
    static func days(untilPayday payday: Int, bill: Int? = nil) -> [ArtMark] {
      let (left, right, y) = (6.0, 156.0, 62.0)
      guard payday > 0 || bill != nil else {
        return [
          .dot(left, y, 5.5, .white),
          .stroke(.circle(right, y, 9), .white, 1.8, dash: [2.5, 4]),
        ]
      }
      let total = max(payday, bill ?? 0, 1)
      let x = { (day: Int) in left + (right - left) * Double(day) / Double(total) }
      var marks: [ArtMark] = []
      if total > 31 {
        marks.append(
          .stroke(
            .lines([ArtPoint(left, y), ArtPoint(right, y)]), .white.faded(0.7), 2.4,
            dash: [0.1, 6]))
      } else if total > 1 {
        let r = min(2.6, max(1.2, (right - left) / Double(total) * 0.28))
        marks += (1..<total).map { .dot(x($0), y, r, .white.faded(0.7)) }
      }
      marks.append(.dot(left, y, 5.5, .white))
      if payday > 0 {
        marks += [.dot(x(payday), y, 14, .white.faded(0.3)), .dot(x(payday), y, 9, .white)]
      }
      if let bill {
        let at = max(9, x(max(0, bill)))
        marks += [
          .fill(.rect(at - 9, y - 7, 18, 14, radius: 3), .white),
          .stroke(.lines([ArtPoint(at - 5, y - 2), ArtPoint(at + 5, y - 2)]), cut, 1.6),
          .stroke(.lines([ArtPoint(at - 5, y + 2.5), ArtPoint(at + 1, y + 2.5)]), cut, 1.6),
        ]
      }
      return marks
    }

    /// What is left of the day, the next event solid.
    static func day(from: Double, to: Double, now: Double, bars: [Bar]) -> [ArtMark] {
      let span = max(1, to - from)
      let x = { (hour: Double) in min(172, max(0, (hour - from) / span * 172)) }
      let next = bars.first { $0.yours && $0.end > now }
      return [.fill(.rect(0, 50, 172, 22, radius: 7), .white.faded(0.2))]
        + bars.filter { x($0.end) > x($0.start) }.map {
          .fill(
            .rect(x($0.start) + 1, 50, max(6, x($0.end) - x($0.start) - 2), 22, radius: 6),
            .white.faded($0 == next ? 1 : $0.yours ? 0.65 : 0.4))
        }
        + [
          .stroke(
            .lines([ArtPoint(max(1, x(now)), 45), ArtPoint(max(1, x(now)), 76)]), .white, 2)
        ]
    }

    /// The people waiting, longest first.
    static func people(_ initials: [String]) -> [ArtMark] {
      initials.prefix(5).enumerated().flatMap { index, initial -> [ArtMark] in
        let x = 13 + Double(index) * 30
        return [
          .dot(x, 61, 13, .white.faded(index == 0 ? 1 : 0.75)), .text(initial, x, 66, 14, cut),
        ]
      }
    }

    // MARK: Circular

    /// Today's items as an arch, finished ones solid, with what is left in the middle.
    static func stones(_ stones: Stones, number: Int) -> [ArtMark] {
      let count = stones.states.count
      let r = min(4.6, 27 * .pi * 1.2 / Double(max(1, count)) * 0.36)
      let dots = stones.states.enumerated().map { index, state -> ArtMark in
        let share = count > 1 ? Double(index) / Double(count - 1) : 0.5
        let angle = Double.pi * (-0.1 + 1.2 * share)
        let (x, y) = (38 - 27 * cos(angle), 42 - 27 * sin(angle))
        return state == .done
          ? .dot(x, y, r, .white) : .stroke(.circle(x, y, max(1, r - 0.7)), .white, 1.6)
      }
      return dots + [.text("\(number)", 38, 52, number > 99 ? 19 : 26, width: 46)]
    }

    /// Everything on today's list is finished.
    static let check: [ArtMark] = [
      .stroke(
        .lines([ArtPoint(24, 39), ArtPoint(34, 49), ArtPoint(53, 27)]), .white, 5)
    ]

    /// An envelope, with whoever has waited longest on it.
    static func letter(_ initial: String?) -> [ArtMark] {
      let envelope: [ArtMark] = [
        .fill(.rect(17, 27, 42, 29, radius: 5), .white),
        .stroke(.lines([ArtPoint(20, 31), ArtPoint(38, 44), ArtPoint(56, 31)]), cut, 2.4),
      ]
      guard let initial else { return envelope }
      return envelope + [
        .dot(57, 25, 12.5, cut), .dot(57, 25, 10.5, .white), .text(initial, 57, 29.5, 12.5, cut),
      ]
    }

    static func summit(share: Double?) -> [ArtMark] {
      let trail = [ArtPoint(12, 56), ArtPoint(30, 39), ArtPoint(37, 43), ArtPoint(50, 25)]
      let behind = share.map { walked(trail, share: $0) } ?? []
      var marks: [ArtMark] = [
        .fill(.lines(trail + [ArtPoint(64, 56)], closed: true), .white.faded(0.45)),
        .stroke(.lines([ArtPoint(50, 25), ArtPoint(50, 13)]), .white, 1.8),
        .fill(
          .lines(
            [
              ArtPoint(50, 12), ArtPoint(60, 12), ArtPoint(57, 15.5), ArtPoint(60, 19),
              ArtPoint(50, 19),
            ], closed: true), .white),
      ]
      if behind.count > 1 { marks.append(.stroke(.lines(behind), .white, 3.2)) }
      if let you = behind.last { marks.append(.dot(you.x, you.y, 5, .white)) }
      return marks
    }

    /// The sun where the day is now, over what is still to come.
    static func sun(now: Double, bars: [Bar]) -> [ArtMark] {
      let (from, to) = (6.0, 22.0)
      let at = min(to, max(from, now))
      func point(_ hour: Double) -> ArtPoint {
        let angle = Double.pi * (hour - from) / (to - from)
        return ArtPoint(38 - 25 * cos(angle), 46 - 25 * sin(angle))
      }
      func x(_ hour: Double) -> Double { 16 + (min(to, max(from, hour)) - from) / (to - from) * 44 }
      let sun = point(at)
      return [
        .stroke(.lines((0...32).map { point(6 + Double($0) / 2) }), .white, 2.2, dash: [0.1, 5]),
        .dot(sun.x, sun.y, 9.5, cut), .dot(sun.x, sun.y, 7, .white),
      ]
        + bars.filter { $0.end > from && $0.start < to }.map {
          .fill(
            .rect(x($0.start), 53, max(5, x($0.end) - x($0.start)), 9, radius: 2.5),
            .white.faded($0.yours ? 1 : 0.5))
        }
    }
  }
}
