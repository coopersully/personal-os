import Foundation

// The decisions waiting in every workspace as the widgets read them (`GET /v1/decisions/open`), and
// what the Decisions widget says. Foundation only. One question shows, the one in front; the others
// are a count and the edges behind it.

struct OpenDecisions: Codable, Equatable {
  struct Question: Codable, Equatable {
    var id: String
    var question: String
    var detail: String?
    /// The stack in nohmi that asks it.
    var path: String
  }
  struct Workspace: Codable, Equatable {
    var workspace: String
    var coverage: String
    var count: Int
    var front: Question?
    var name: String { TodayGlanceText.workspaceName(workspace) }
  }
  /// The workspace whose question comes first is first.
  var workspaces: [Workspace]
  /// Workspaces the person keeps out of this device's widgets. Nothing about them is kept here.
  var turnedOff: [String]? = nil

  static func decode(_ data: Data) throws -> OpenDecisions {
    struct Answer: Decodable { var decisions: OpenDecisions }
    var decisions = try JSONDecoder().decode(Answer.self, from: data).decisions
    // A workspace this account can't open asks nothing.
    decisions.workspaces.removeAll { $0.coverage == "no_access" }
    return decisions
  }
  /// Only what this device's widgets may show. Nil is every workspace.
  func only(_ visible: Set<String>?) -> OpenDecisions {
    guard let visible else { return self }
    var copy = self
    copy.workspaces.removeAll { !visible.contains($0.workspace) }
    let gone = workspaces.map(\.workspace).filter { !visible.contains($0) }
    copy.turnedOff = (turnedOff ?? []).filter { !gone.contains($0) } + gone
    return copy
  }
}

struct DecisionsStory {
  let decisions: OpenDecisions
  var stale = false

  private var waiting: [OpenDecisions.Workspace] { decisions.workspaces.filter { $0.count > 0 } }
  private var unread: [String] {
    decisions.workspaces.filter { $0.coverage != "covered" }.map(\.name)
  }
  var total: Int { waiting.reduce(0) { $0 + $1.count } }
  /// Every workspace was read just now and none asks anything.
  var isClear: Bool {
    total == 0 && !stale && unread.isEmpty && (decisions.turnedOff ?? []).isEmpty
  }
  var front: (workspace: OpenDecisions.Workspace, question: OpenDecisions.Question)? {
    waiting.lazy.compactMap { row in row.front.map { (row, $0) } }.first
  }
  /// The colors of the next two cards: other workspaces first, as each shows its own front one.
  var behind: [ArtColor] {
    let next =
      waiting.dropFirst()
      + waiting.flatMap { Array(repeating: $0, count: max(0, min(2, $0.count - 1))) }
    return next.prefix(2).map { WorkspaceLine.color($0.workspace) }
  }
  var discs: [WidgetArt.Disc] {
    waiting.map {
      .init(name: $0.name, count: $0.count, color: WorkspaceLine.color($0.workspace))
    }
  }

  /// "3 decisions". A count only, so it may show on a locked iPhone.
  var title: String {
    if total > 0 { return total == 1 ? "1 decision" : "\(total) decisions" }
    if stale { return "Decisions when last checked" }
    return isClear ? "All decided" : "No decisions so far"
  }
  /// Why there may be more than it says.
  private var gap: String? {
    if stale { return "May be outdated" }
    if !unread.isEmpty {
      return "Couldn\u{2019}t check \(unread.joined(separator: " or "))"
    }
    // With something to decide, a workspace the person turned off needs no mention.
    guard total == 0, let off = decisions.turnedOff, !off.isEmpty else { return nil }
    return off.count == 1
      ? "\(TodayGlanceText.workspaceName(off[0])) is off for widgets"
      : "\(off.count) workspaces are off for widgets"
  }
  private var sky: WidgetSky {
    if stale { return .fog }
    switch front?.workspace.workspace {
    case "mail": return .mail
    case "calendar": return .calendar
    case "finances": return .okay
    case "tasks": return .tasks
    default: return isClear ? .day : .fog
    }
  }

  /// With the question beside or below it, the story is the count and where they wait. Without one,
  /// it is the count over a stack of cards.
  func story(hidden: Bool = false, besideCard: Bool = false) -> WidgetStory {
    var story = WidgetStory(title: title, sky: sky)
    guard total > 0 else {
      if isClear { story.detail = "Something new will show here." } else { story.detail = gap }
      let isClear = isClear
      story.art = { canvas, plain in isClear ? WidgetArt.decided(canvas, plain: plain) : [] }
      return story
    }
    story.note = gap
    story.spoken = waiting.map { "\($0.name), \($0.count)" }.joined(separator: ". ")
    if besideCard {
      let discs = discs
      story.art = { canvas, plain in WidgetArt.waiting(discs, canvas, plain: plain) }
      return story
    }
    if !hidden, let front {
      story.detail = front.question.question
      story.detailIsPrivate = true
    }
    let (color, behind) = (WorkspaceLine.color((front?.workspace ?? waiting[0]).workspace), behind)
    story.art = { canvas, plain in WidgetArt.cards(canvas, color: color, behind: behind, plain: plain) }
    return story
  }
}

extension WidgetArt {
  /// A decision card with its two answers, and the next ones' edges below it.
  static func cards(_ c: ArtCanvas, color: ArtColor, behind: [ArtColor], plain: Bool) -> [ArtMark] {
    let tall = c.isTall
    let w = min(c.width - 40, tall ? 260 : 170)
    let h = tall ? 128.0 : 50
    let step = tall ? 13.0 : 7
    let x = (c.width - w) / 2
    let y = c.floor - (tall ? 60 : 14) - h - step * 2
    let cards = behind.enumerated().reversed().map { index, next -> ArtMark in
      let inset = Double(index + 1) * (tall ? 14 : 8)
      let paint = plain ? ArtColor.white.faded(index == 0 ? 0.5 : 0.28) : mixed(next, index == 0 ? 0.55 : 0.72)
      return .fill(
        .rect(
          x + inset, y + Double(index + 1) * step, w - inset * 2, h, radius: tall ? 22 : 13), paint)
    }
    let r = tall ? 17.0 : 9
    let pill = (w - r * 2 - 10) / 2
    let foot = y + h - r * 2 - (tall ? 16 : 9)
    let quiet = plain ? ArtColor(0, 0.35) : ArtColor(0xe4e1da)
    let main = plain ? ArtColor(0) : color
    return cards + [
      .fill(.rect(x, y, w, h, radius: tall ? 24 : 14), .white),
      .stroke(
        .lines([ArtPoint(x + r + 3, y + h * 0.24), ArtPoint(x + w * 0.62, y + h * 0.24)]),
        plain ? ArtColor(0, 0.7) : ArtColor(0x202024), tall ? 6 : 4),
      .fill(.rect(x + r, foot, pill, r * 2, radius: r), quiet),
      .fill(.rect(x + r + pill + 10, foot, pill, r * 2, radius: r), main),
    ]
  }
  /// A workspace's color on paper: the edge of a card that waits its turn.
  static func mixed(_ color: ArtColor, _ paper: Double) -> ArtColor {
    .mix(color.hex, 0xffffff, paper)
  }

  /// How many wait in each workspace that asks something, over its name.
  static func waiting(_ discs: [Disc], _ c: ArtCanvas, plain: Bool) -> [ArtMark] {
    let columns = c.width > 250 ? max(1, discs.count) : min(2, discs.count)
    let rows = (discs.count + columns - 1) / columns
    let r = c.isTall ? 24.0 : columns > 2 || c.width > 250 ? 19 : 12
    let size = c.isTall ? 14.0 : c.width > 250 ? 12.5 : 10.5
    let foot = c.isTall ? c.height * 0.62 : c.height - (c.width > 250 ? 18 : 15)
    let step = min(c.width / Double(columns), c.isTall ? 86 : c.width > 250 ? 84 : 68)
    return discs.enumerated().flatMap { index, disc -> [ArtMark] in
      let x = 6 + step * (Double(index % columns) + 0.5)
      let name = foot - Double(rows - 1 - index / columns) * 46
      // White, because its own color is often the sky's.
      return [
        .dot(x, name - size - 3 - r, r, .white),
        .text(
          "\(min(99, disc.count ?? 0))", x, name - size - 3 - r + r * 0.37, r * 1.05,
          plain ? ArtColor(0) : disc.color),
        .text(disc.name, x, name, size, .white, width: step - 4),
      ]
    }
  }

  /// Nothing left on the pile: one check.
  static func decided(_ c: ArtCanvas, plain: Bool) -> [ArtMark] {
    let r = c.isTall ? 58.0 : 28
    let (x, y) = (c.width / 2, c.isTall ? c.height * 0.58 : c.floor - r - 16)
    return [
      .dot(x, y, r * 1.3, .white.faded(0.35)), .dot(x, y, r, .white),
      .stroke(
        .lines([
          ArtPoint(x - r * 0.4, y + r * 0.02), ArtPoint(x - r * 0.1, y + r * 0.32),
          ArtPoint(x + r * 0.42, y - r * 0.28),
        ]), plain ? ArtColor(0) : ArtColor(0x2c67b8), r * 0.17),
    ]
  }
}
