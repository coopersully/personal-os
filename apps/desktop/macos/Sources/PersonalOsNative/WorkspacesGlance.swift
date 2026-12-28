import Foundation

// What is waiting in each workspace, from the same glance Today reads. Foundation only. A workspace
// that wasn't checked says so, and never counts as clear.

struct WorkspaceLine: Equatable, Identifiable {
  var workspace: String
  /// How many things wait there. Nil when nohmi couldn't look, or this widget may not say.
  var count: Int?
  /// The one thing to know. Private: it can name a person, an event or a bill.
  var words: String
  var id: String { workspace }
  var name: String { TodayGlanceText.workspaceName(workspace) }
  var path: String { "/\(workspace)" }

  static let order = ["calendar", "tasks", "mail", "finances"]

  static func lines(_ glance: TodayGlance, now: Date, stale: Bool = false) -> [WorkspaceLine] {
    let old = stale || !glance.isRecent(at: now)
    // The Mac keeps some workspaces' rows out of its widgets. Then a missing row proves nothing.
    // A yes or no question past the listed rows is in `decisions`, and not in `more`.
    let known = Set(glance.needsYou.map(\.id) + (glance.decisions ?? []).map(\.id))
    let listed = known.count + (glance.more ?? []).reduce(0) { $0 + $1.count }
    let sawAll = listed >= glance.verdict.count
    return order.compactMap { workspace in
      guard let source = glance.sources.first(where: { $0.workspace == workspace }),
        source.coverage != "not_connected", source.coverage != "no_access"
      else { return nil }
      if old || source.coverage != "covered" {
        return WorkspaceLine(workspace: workspace, count: nil, words: "Not checked yet")
      }
      let rows = glance.needsYou.filter { $0.workspace == workspace }
      let asked = (glance.decisions ?? []).filter { $0.workspace == workspace }.map(\.id)
      let count =
        Set(rows.map(\.id) + asked).count
        + ((glance.more ?? []).first { $0.workspace == workspace }?.count ?? 0)
      if let first = rows.first {
        return WorkspaceLine(workspace: workspace, count: count, words: first.title)
      }
      if count == 0, !sawAll {
        return WorkspaceLine(workspace: workspace, count: nil, words: "See it in nohmi")
      }
      return WorkspaceLine(
        workspace: workspace, count: count, words: quiet(workspace, glance, now: now, count: count))
    }
  }

  private static func quiet(_ workspace: String, _ glance: TodayGlance, now: Date, count: Int)
    -> String
  {
    if count > 0 { return count == 1 ? "1 thing needs you" : "\(count) things need you" }
    switch workspace {
    case "calendar":
      if let next = glance.nextEvent, let start = parseDate(next.startsAt), start > now {
        return "\(next.title) at \(TodayHeadline.clock(start, timeZone: glance.timeZone))"
      }
      return glance.eventsLeft == 0 ? "Nothing left today" : "Nothing needs you"
    case "finances": return glance.money?.text ?? "Nothing needs you"
    case "mail": return "Nobody\u{2019}s waiting"
    default: return "Nothing due"
    }
  }

  static func discs(_ lines: [WorkspaceLine]) -> [WidgetArt.Disc] {
    lines.map { .init(name: $0.name, count: $0.count, color: color($0.workspace)) }
  }
  /// The workspaces' own colors (design tokens, light).
  static func color(_ workspace: String) -> ArtColor {
    switch workspace {
    case "calendar": return ArtColor(0x005be6)
    case "mail": return ArtColor(0xd4005a)
    case "finances": return ArtColor(0x007f3d)
    default: return ArtColor(0x7928ff)
    }
  }
}

enum WorkspacesStory {
  /// Counts only: "3 things need you".
  static func title(_ lines: [WorkspaceLine], _ glance: TodayGlance, now: Date, stale: Bool)
    -> String
  {
    let verdict = glance.effectiveVerdict(now: now, hostStale: stale)
    if verdict.kind.isSetupState {
      return TodayGlanceText.verdictLine(verdict, timeZone: glance.timeZone, now: now)
    }
    if stale || !glance.isRecent(at: now) { return "Your day may have changed" }
    if verdict.count > 0 {
      return verdict.count == 1 ? "1 thing needs you" : "\(verdict.count) things need you"
    }
    return lines.contains { $0.count == nil } ? "Nothing needs you so far" : "Nothing needs you"
  }

  /// The small widget: a disc for each workspace, with how much waits there.
  static func small(_ lines: [WorkspaceLine], _ glance: TodayGlance, now: Date, stale: Bool)
    -> WidgetStory
  {
    let hour = TodayHeadline.hour(now, timeZone: glance.timeZone)
    let sky: WidgetSky
    if stale || !glance.isRecent(at: now) {
      sky = .fog
    } else {
      switch TodayHeadline.sky(hour) {
      case .dawn: sky = .dawn
      case .day: sky = .day
      case .night, .unknown: sky = .night
      }
    }
    let discs = WorkspaceLine.discs(lines)
    return WidgetStory(
      title: title(lines, glance, now: now, stale: stale), sky: sky,
      spoken: lines.map { "\($0.name), \($0.count.map(String.init) ?? "not checked")" }
        .joined(separator: ". "),
      art: { canvas, plain in
        WidgetArt.discs(discs, canvas, ink: plain || !sky.isPale ? .white : .ink, plain: plain)
      })
  }
}
