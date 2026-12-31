import SwiftUI
import WidgetKit

// Decisions: how many yes or no questions wait in nohmi, and the one in front. It answers nothing; a
// tap opens the stack that asks. Shared by the Mac widget bundle and the iPhone widget extension.

struct DecisionsEntry: TimelineEntry {
  let date: Date
  let read: WidgetRead<OpenDecisions>
  /// Who the decisions were read for. Previews have none.
  var identity: String?
  var isPreview = false
  /// Checked again when it is drawn, so a sign-out or a workspace turned off since then wins.
  var current: WidgetRead<OpenDecisions> {
    if isPreview { return read }
    if let closed = WidgetSource.decisionsClosed { return .failed(closed) }
    let shown = read.shown(readFor: identity, signedIn: WidgetSource.identity, isPreview: false)
    guard case .ready(let decisions, let stale) = shown else { return shown }
    return .ready(decisions.only(WidgetSource.decisionsVisible), stale: stale)
  }
}

struct DecisionsProvider: TimelineProvider {
  func placeholder(in context: Context) -> DecisionsEntry {
    DecisionsEntry(date: Date(), read: .ready(.sample, stale: false), isPreview: true)
  }
  func getSnapshot(in context: Context, completion: @escaping (DecisionsEntry) -> Void) {
    if context.isPreview { return completion(placeholder(in: context)) }
    Task { completion(await entry()) }
  }
  func getTimeline(in context: Context, completion: @escaping (Timeline<DecisionsEntry>) -> Void) {
    Task {
      let entry = await entry()
      completion(Timeline(entries: [entry], policy: .after(entry.date.addingTimeInterval(1800))))
    }
  }
  private func entry() async -> DecisionsEntry {
    let identity = WidgetSource.identity
    let read = await WidgetSource.reader("decisions", closed: { WidgetSource.decisionsClosed }) {
      // A workspace kept out of widgets is dropped before the answer is kept.
      try OpenDecisions.decode(await WidgetSource.send("GET", "/v1/decisions/open", as: $0))
        .only(WidgetSource.decisionsVisible)
    }.load(for: identity)
    return DecisionsEntry(date: Date(), read: read, identity: identity)
  }
}

struct DecisionsContent: View {
  let entry: DecisionsEntry
  let family: WidgetFamily
  @Environment(\.redactionReasons) private var redaction

  var body: some View {
    switch entry.current {
    case .failed(let failure):
      WidgetPicture(story: .failed(failure, page: "decisions", workspace: "nohmi"), family: family)
    case .ready(let decisions, let stale):
      let story = DecisionsStory(decisions: decisions, stale: stale)
      let hidden = redaction.contains(.privacy)
      if family == .systemSmall || hidden {
        WidgetPicture(story: story.story(hidden: hidden), family: family)
      } else if let front = story.front {
        let place = DecisionCardPlace(family)
        WidgetPicture(
          story: story.story(besideCard: true), family: family, wordsWidth: place.words,
          artWidth: place.art.width, artHeight: place.art.height
        ) { frame in
          WidgetDecisionCard(
            workspace: front.workspace, question: front.question, behind: story.behind,
            place: place, frame: frame)
        }
      } else {
        WidgetPicture(story: story.story(), family: family)
      }
    }
  }
}

/// Where the card lies in each size, in design points. Its right edge keeps `margin` from the widget's.
struct DecisionCardPlace {
  let left: Double
  let top: Double
  let height: Double
  let margin: Double
  /// How far each card behind it shows below.
  let step: Double
  let words: Double?
  let art: CGSize
  let type: Double
  init(_ family: WidgetFamily) {
    switch family {
    case .systemLarge:
      (left, top, height, margin, step) = (16, 178, 168, 16, 9)
      (words, art, type) = (nil, CGSize(width: 364, height: 168), 22)
    case .systemExtraLarge:
      (left, top, height, margin, step) = (372, 50, 262, 22, 12)
      (words, art, type) = (350, CGSize(width: 356, height: 382), 27)
    default:
      (left, top, height, margin, step) = (146, 14, 128, 14, 7)
      (words, art, type) = (142, CGSize(width: 140, height: 170), 16.5)
    }
  }
}

/// The question in front, on top of the ones that follow, as nohmi's own stack shows it.
struct WidgetDecisionCard: View {
  let workspace: OpenDecisions.Workspace
  let question: OpenDecisions.Question
  let behind: [ArtColor]
  let place: DecisionCardPlace
  let frame: WidgetFrame
  @ScaledMetric(relativeTo: .headline) private var unit = 1.0

  var body: some View {
    let width = frame.size.width - frame(place.left + place.margin)
    let height = frame(place.height)
    // Smaller iPhones draw smaller widgets, and the question still has to fit.
    let type = place.type * min(1, frame(1))
    let quiet = frame.plain ? Color.white : WidgetSheet.quiet
    ZStack(alignment: .top) {
      ForEach(Array(behind.enumerated().reversed()), id: \.offset) { index, color in
        let next = Double(index + 1)
        RoundedRectangle(cornerRadius: 18, style: .continuous)
          .fill(
            frame.plain
              ? .white.opacity(index == 0 ? 0.12 : 0.07)
              : Color(art: WidgetArt.mixed(color, index == 0 ? 0.55 : 0.72))
          )
          .frame(width: width - frame(next * 18), height: height)
          // Tinted cards are see-through, so only the edge below the card in front is drawn.
          .mask(alignment: .bottom) { Rectangle().frame(height: frame.plain ? frame(place.step) : height) }
          .offset(y: frame(next * place.step))
      }
      VStack(alignment: .leading, spacing: frame(4)) {
        HStack(spacing: 6) {
          WidgetDot(color: Color(art: WorkspaceLine.color(workspace.workspace)), plain: frame.plain)
          Text(workspace.name).font(.system(size: max(11, type * 0.62) * unit, weight: .semibold))
            .foregroundStyle(quiet)
        }
        Text(question.question)
          .font(.system(size: type * unit, weight: .bold)).tracking(-0.2)
          .lineLimit(3).minimumScaleFactor(0.8).layoutPriority(1)
        if let detail = question.detail, !detail.isEmpty {
          Text(detail).font(.system(size: max(11.5, type * 0.68) * unit, weight: .medium))
            .foregroundStyle(quiet).lineLimit(2).minimumScaleFactor(0.9)
        }
      }
      .privacySensitive()
      .padding(frame(place.type * 0.85))
      .frame(width: width, height: height, alignment: .topLeading)
      .widgetSheet(frame.plain)
    }
    .offset(x: frame(place.left), y: frame(place.top))
    .accessibilityElement(children: .combine)
  }
}

struct DecisionsWidget: Widget {
  nonisolated static let kind = "app.personal-os.decisions"
  var body: some WidgetConfiguration {
    StaticConfiguration(kind: Self.kind, provider: DecisionsProvider()) { DecisionsView(entry: $0) }
      .configurationDisplayName("Decisions")
      .description("How many decisions wait for you, and the first one.")
      .supportedFamilies(.everySize)
      .contentMarginsDisabled()
  }
}

struct DecisionsView: View {
  let entry: DecisionsEntry
  @Environment(\.widgetFamily) private var family
  var body: some View { content.widgetURL(WidgetSource.url(.page(path))) }
  /// The stack that asks the question in front.
  private var path: String {
    guard case .ready(let decisions, let stale) = entry.current else { return "/today" }
    return DecisionsStory(decisions: decisions, stale: stale).front?.question.path ?? "/today"
  }
  @ViewBuilder private var content: some View {
    #if os(iOS)
      if family.isOnLockScreen {
        DecisionsLock(entry: entry, family: family)
      } else {
        DecisionsContent(entry: entry, family: family)
      }
    #else
      DecisionsContent(entry: entry, family: family)
    #endif
  }
}

extension OpenDecisions {
  /// The widget gallery's preview; never shown as real decisions.
  static let sample = OpenDecisions(workspaces: [
    Workspace(
      workspace: "calendar", coverage: "covered", count: 1,
      front: Question(
        id: "1", question: "Move \u{201C}Gym\u{201D} to Thursday at 6:00?",
        detail: "Dinner overlaps it on Wednesday", path: "/calendar/decisions")),
    Workspace(
      workspace: "mail", coverage: "covered", count: 2,
      front: Question(
        id: "2", question: "Reply to Dana Kim?", detail: "Confirm the lease renewal",
        path: "/mail/decisions")),
    Workspace(
      workspace: "finances", coverage: "covered", count: 1,
      front: Question(
        id: "3", question: "File Corner Bakery under Eating out?", detail: "Checking \u{00B7} $18.40",
        path: "/finances/decisions")),
    Workspace(workspace: "tasks", coverage: "covered", count: 0, front: nil),
  ])
}
