import AppIntents
import SwiftUI
import WidgetKit

// Notes on the Home Screen and the Mac desktop: the pages written lately, and one page kept in view
// with its to-dos checkable. Shared by both widget bundles. Private pages are never listed.

/// Checks one to-do on a page, or clears it.
struct CheckNoteLineIntent: AppIntent {
  static var title: LocalizedStringResource = "Check a to-do on a note"
  static var isDiscoverable = false
  static var authenticationPolicy: IntentAuthenticationPolicy = .requiresAuthentication
  @Parameter(title: "Note") var note: String
  @Parameter(title: "To-do") var line: String
  @Parameter(title: "Done") var checked: Bool
  @Parameter(title: "Session") var identity: String
  init() {}
  init(note: String, line: NotePage.Line, identity: String) {
    self.note = note
    self.line = line.id
    self.checked = !line.checked
    self.identity = identity
  }
  func perform() async throws -> some IntentResult {
    guard UUID(uuidString: note) != nil else {
      throw NativeError.message("Open nohmi to change this note.")
    }
    _ = try await WidgetSource.send(
      "POST", NotePage.path(note) + "/edits",
      body: ["edits": [["action": "check", "blockId": line, "checked": checked] as [String: Any]]],
      as: identity)
    WidgetCenter.shared.reloadTimelines(ofKind: OneNoteWidget.kind)
    WidgetCenter.shared.reloadTimelines(ofKind: RecentNotesWidget.kind)
    return .result()
  }
}

enum NotesReader {
  static func list(for identity: String?) async -> WidgetRead<NoteList> {
    await WidgetSource.reader("notes") {
      try NoteList.decode(await WidgetSource.send("GET", NoteList.path, as: $0))
    }.load(for: identity)
  }
  /// For choosing a note, so nothing is kept.
  static func search(_ words: String) async throws -> NoteList {
    guard let identity = WidgetSource.identity else { throw WidgetReadFailure.signedOut }
    return try NoteList.decode(
      await WidgetSource.send("GET", NoteList.path(matching: words), as: identity))
  }
  static func page(_ id: String, for identity: String?) async -> WidgetRead<NotePage> {
    guard UUID(uuidString: id) != nil else { return .failed(.notFound) }
    return await WidgetSource.reader("note-\(id)") {
      try NotePage.decode(await WidgetSource.send("GET", NotePage.path(id), as: $0))
    }.load(for: identity)
  }
}

// MARK: Recent notes

struct RecentNotesEntry: TimelineEntry {
  let date: Date
  let read: WidgetRead<NoteList>
  var identity: String?
  var isPreview = false
  var current: WidgetRead<NoteList> {
    read.shown(readFor: identity, signedIn: WidgetSource.identity, isPreview: isPreview)
  }
}

struct RecentNotesProvider: TimelineProvider {
  func placeholder(in context: Context) -> RecentNotesEntry {
    RecentNotesEntry(date: Date(), read: .ready(.sample(), stale: false), isPreview: true)
  }
  func getSnapshot(in context: Context, completion: @escaping (RecentNotesEntry) -> Void) {
    if context.isPreview { return completion(placeholder(in: context)) }
    Task { completion(await entry()) }
  }
  func getTimeline(in context: Context, completion: @escaping (Timeline<RecentNotesEntry>) -> Void)
  {
    Task {
      let first = await entry()
      completion(Timeline(entries: [first], policy: .after(first.date.addingTimeInterval(1800))))
    }
  }
  private func entry() async -> RecentNotesEntry {
    let identity = WidgetSource.identity
    return RecentNotesEntry(date: Date(), read: await NotesReader.list(for: identity), identity: identity)
  }
}

struct RecentNotesContent: View {
  let entry: RecentNotesEntry
  let family: WidgetFamily
  @Environment(\.redactionReasons) private var redaction
  private var hidden: Bool { redaction.contains(.privacy) }

  /// Small widgets are one tap target, so they open the note they name.
  static func url(_ entry: RecentNotesEntry, family: WidgetFamily) -> URL {
    if family == .systemSmall, case .ready(let list, _) = entry.current, let first = list.shown.first
    {
      return WidgetSource.url(.note(first.id))
    }
    return WidgetSource.url(.notes)
  }

  var body: some View {
    switch entry.current {
    case .failed(let failure):
      WidgetPicture(story: .failed(failure, page: "notes", workspace: "Notes"), family: family)
    case .ready(let list, let stale):
      let story = NotesStory.recent(
        list, stale: stale, now: entry.date, small: family == .systemSmall, hidden: hidden)
      WidgetBoard(story: story, family: family, count: hidden ? 0 : list.shown.count) {
        frame, height in
        ForEach(list.shown.prefix(family.rows)) { note in
          Link(destination: WidgetSource.url(.note(note.id))) {
            WidgetRow(
              title: note.name,
              detail: note.preview.split(separator: "\n").first.map(String.init), plain: frame.plain
            ) {
              if let icon = note.icon { Text(icon).font(.system(size: 17)).frame(width: 22) }
            } trailing: {
              EmptyView()
            }
            .frame(height: height)
            .accessibilityElement(children: .combine)
          }
        }
        .privacySensitive()
      }
    }
  }
}

struct RecentNotesWidget: Widget {
  nonisolated static let kind = "app.personal-os.notes-recent"
  var body: some WidgetConfiguration {
    StaticConfiguration(kind: Self.kind, provider: RecentNotesProvider()) {
      RecentNotesView(entry: $0)
    }
    .configurationDisplayName("Recent notes")
    .description("The pages you wrote on lately. Private notes stay out.")
    .supportedFamilies(.everySize)
    .contentMarginsDisabled()
  }
}

struct RecentNotesView: View {
  let entry: RecentNotesEntry
  @Environment(\.widgetFamily) private var family
  var body: some View { content.widgetURL(RecentNotesContent.url(entry, family: family)) }
  @ViewBuilder private var content: some View {
    #if os(iOS)
      if family.isOnLockScreen {
        RecentNotesLock(entry: entry, family: family)
      } else {
        RecentNotesContent(entry: entry, family: family)
      }
    #else
      RecentNotesContent(entry: entry, family: family)
    #endif
  }
}

// MARK: One note

struct NoteEntity: AppEntity {
  static var typeDisplayRepresentation: TypeDisplayRepresentation = "Note"
  static var defaultQuery = NoteQuery()
  var id: String
  var name: String
  var displayRepresentation: DisplayRepresentation { DisplayRepresentation(title: "\(name)") }
}
/// The latest notes to choose from, and a search for the older ones.
struct NoteQuery: EntityStringQuery {
  private func notes() async -> [NoteEntity] {
    guard case .ready(let list, _) = await NotesReader.list(for: WidgetSource.identity) else {
      return []
    }
    // The person is choosing, so their private pages are here too.
    return list.pages.map { NoteEntity(id: $0.id, name: $0.name) }
  }
  func entities(for identifiers: [String]) async throws -> [NoteEntity] {
    let all = await notes()
    var chosen: [NoteEntity] = []
    for id in identifiers {
      if let listed = all.first(where: { $0.id == id }) {
        chosen.append(listed)
      } else if case .ready(let page, _) = await NotesReader.page(id, for: WidgetSource.identity) {
        chosen.append(NoteEntity(id: id, name: page.name))
      } else {
        // Still the one they chose, even when it can't be read now.
        chosen.append(NoteEntity(id: id, name: "Note"))
      }
    }
    return chosen
  }
  func entities(matching string: String) async throws -> [NoteEntity] {
    try await NotesReader.search(string).pages.map { NoteEntity(id: $0.id, name: $0.name) }
  }
  func suggestedEntities() async throws -> [NoteEntity] { await notes() }
}

struct OneNoteConfiguration: WidgetConfigurationIntent {
  static var title: LocalizedStringResource = "One note"
  static var description = IntentDescription(
    "Choose a note. With none chosen, it is the one you pinned, or the latest.")
  @Parameter(title: "Note") var note: NoteEntity?
}

struct OneNoteEntry: TimelineEntry {
  let date: Date
  let read: WidgetRead<NotePage>
  var identity: String?
  var isPreview = false
  var current: WidgetRead<NotePage> {
    read.shown(readFor: identity, signedIn: WidgetSource.identity, isPreview: isPreview)
  }
}

struct OneNoteProvider: AppIntentTimelineProvider {
  func placeholder(in context: Context) -> OneNoteEntry {
    OneNoteEntry(date: Date(), read: .ready(.sample(), stale: false), isPreview: true)
  }
  func snapshot(for configuration: OneNoteConfiguration, in context: Context) async -> OneNoteEntry {
    context.isPreview ? placeholder(in: context) : await entry(configuration)
  }
  func timeline(for configuration: OneNoteConfiguration, in context: Context) async -> Timeline<
    OneNoteEntry
  > {
    let first = await entry(configuration)
    return Timeline(entries: [first], policy: .after(first.date.addingTimeInterval(1800)))
  }
  private func entry(_ configuration: OneNoteConfiguration) async -> OneNoteEntry {
    let identity = WidgetSource.identity
    var read: WidgetRead<NotePage>
    if let chosen = configuration.note {
      read = await NotesReader.page(chosen.id, for: identity)
    } else {
      switch await NotesReader.list(for: identity) {
      case .failed(let failure): read = .failed(failure)
      case .ready(let list, let stale):
        if let first = list.first {
          read = await NotesReader.page(first.id, for: identity)
          // An old list may point at a page that isn't the latest anymore.
          if stale, case .ready(let page, _) = read { read = .ready(page, stale: true) }
        } else {
          read = .ready(.none, stale: stale)
        }
      }
    }
    return OneNoteEntry(date: Date(), read: read, identity: identity)
  }
}

struct OneNoteContent: View {
  let entry: OneNoteEntry
  let family: WidgetFamily
  @Environment(\.redactionReasons) private var redaction
  @ScaledMetric(relativeTo: .body) private var unit = 1.0
  private var hidden: Bool { redaction.contains(.privacy) }

  static func url(_ entry: OneNoteEntry) -> URL {
    guard case .ready(let page, _) = entry.current, !page.id.isEmpty else {
      return WidgetSource.url(.notes)
    }
    return WidgetSource.url(.note(page.id))
  }

  var body: some View {
    switch entry.current {
    case .failed(let failure):
      WidgetPicture(story: .failed(failure, page: "notes", workspace: "Notes"), family: family)
    case .ready(let page, let stale) where page.id.isEmpty:
      WidgetPicture(story: NotesStory.none(stale: stale), family: family)
    case .ready(let page, let stale):
      let story = NotesStory.one(page, stale: stale, now: entry.date, hidden: hidden)
      if hidden || page.lines.isEmpty {
        WidgetPicture(story: story, family: family)
      } else {
        paper(page, story, canPress: !stale && entry.identity != nil)
      }
    }
  }

  /// The page itself, instead of a drawing of one.
  @ViewBuilder private func paper(_ page: NotePage, _ story: WidgetStory, canPress: Bool)
    -> some View
  {
    let beside = family == .systemMedium || family == .systemExtraLarge
    WidgetPicture(
      story: beside ? story : story.bare,
      family: family, wordsWidth: family == .systemMedium ? 147 : beside ? 300 : nil,
      artWidth: family == .systemMedium ? 152 : beside ? 306 : nil
    ) { frame in
      if family == .systemMedium {
        WidgetSideSheet(frame: frame, left: 152) {
          lines(page, frame, canPress: canPress).padding(.vertical, frame(12))
        }
      } else if beside {
        WidgetWideSheet(frame: frame, left: 306) {
          lines(page, frame, canPress: canPress).padding(.vertical, frame(20))
        }
      } else {
        WidgetFootSheet(frame: frame, top: family == .systemSmall ? 66 : 82) {
          lines(page, frame, canPress: canPress && family.isTall).padding(.top, frame(7))
        }
      }
    }
  }

  /// As many lines as fit, the last one fading out where the page goes on.
  private func lines(_ page: NotePage, _ frame: WidgetFrame, canPress: Bool) -> some View {
    Color.clear.overlay(alignment: .topLeading) {
      VStack(alignment: .leading, spacing: frame(family.isTall ? 7 : 5)) {
        ForEach(page.lines) { line in
          NoteLineView(
            line: line, note: page.id, identity: canPress ? entry.identity : nil,
            size: (family.isTall ? 14.5 : 13) * unit, plain: frame.plain)
        }
      }
      .fixedSize(horizontal: false, vertical: true)
      .privacySensitive()
    }
    .clipped()
    .mask(
      LinearGradient(
        stops: [
          .init(color: .black, location: 0), .init(color: .black, location: 0.84),
          .init(color: .clear, location: 1),
        ], startPoint: .top, endPoint: .bottom))
  }
}

extension WidgetStory {
  /// Only the words, where the page is under them.
  fileprivate var bare: WidgetStory {
    var story = self
    story.art = { _, _ in [] }
    return story
  }
}

private struct NoteLineView: View {
  let line: NotePage.Line
  let note: String
  /// Nil where a to-do can't be pressed.
  let identity: String?
  let size: CGFloat
  let plain: Bool

  var body: some View {
    HStack(alignment: .firstTextBaseline, spacing: size * 0.5) {
      switch line.kind {
      case .todo:
        if let identity {
          Button(intent: CheckNoteLineIntent(note: note, line: line, identity: identity)) { box }
            .buttonStyle(.plain)
            .accessibilityLabel(line.checked ? "Clear \(line.text)" : "Check off \(line.text)")
        } else {
          box.accessibilityLabel(line.checked ? "Done" : "To do")
        }
      case .bullet: Text("\u{2022}").foregroundStyle(quiet)
      case .number: Text("\(line.number).").foregroundStyle(quiet).monospacedDigit()
      case .text, .heading, .quote, .code: EmptyView()
      }
      Text(line.text)
        .fontWeight(line.kind == .heading ? .bold : .regular)
        .fontDesign(line.kind == .code ? .monospaced : .default)
        .italic(line.kind == .quote)
        .foregroundStyle(line.checked ? quiet : plain ? .white : Color(art: .ink))
        .lineLimit(line.kind == .code ? 4 : 3)
    }
    .font(.system(size: size))
    .padding(.leading, CGFloat(min(3, line.indent)) * size)
  }
  private var quiet: Color { plain ? .white.opacity(0.7) : WidgetSheet.quiet }
  private var box: some View {
    Image(systemName: line.checked ? "checkmark.circle.fill" : "circle")
      .font(.system(size: size * 1.15))
      .foregroundStyle(plain ? .white : Color(hex: 0xa65f00))
      .contentShape(Circle().inset(by: -6))
  }
}

struct OneNoteWidget: Widget {
  nonisolated static let kind = "app.personal-os.notes-one"
  var body: some WidgetConfiguration {
    AppIntentConfiguration(
      kind: Self.kind, intent: OneNoteConfiguration.self, provider: OneNoteProvider()
    ) { OneNoteView(entry: $0) }
    .configurationDisplayName("One note")
    .description("Keep one page in view and check off its to-dos.")
    .supportedFamilies(.everySize)
    .contentMarginsDisabled()
  }
}

struct OneNoteView: View {
  let entry: OneNoteEntry
  @Environment(\.widgetFamily) private var family
  var body: some View { content.widgetURL(OneNoteContent.url(entry)) }
  @ViewBuilder private var content: some View {
    #if os(iOS)
      if family.isOnLockScreen {
        OneNoteLock(entry: entry, family: family)
      } else {
        OneNoteContent(entry: entry, family: family)
      }
    #else
      OneNoteContent(entry: entry, family: family)
    #endif
  }
}

// MARK: Gallery previews; never shown as real notes

extension NoteList {
  static func sample(now: Date = Date()) -> NoteList {
    func note(_ id: String, _ icon: String?, _ title: String, _ preview: String, _ hours: Double)
      -> NoteBrief
    {
      NoteBrief(
        id: id, title: title, icon: icon, preview: preview,
        updatedAt: ISO8601DateFormatter().string(from: now.addingTimeInterval(-hours * 3600)))
    }
    return NoteList(pages: [
      note("1", "\u{1F33F}", "Garden plan", "Tomatoes along the fence\nMint in its own pot\nAsk Rosa about soil", 2),
      note("2", "\u{1F4D6}", "Book list", "The Overstory\nPiranesi", 26),
      note("3", "\u{1F3D4}", "Trip to Maine", "Ferry leaves at 9:40", 50),
    ])
  }
}
extension NotePage {
  /// Nothing written yet.
  static let none = NotePage(id: "", title: "", updatedAt: "", lines: [], todos: 0, done: 0)
  static func sample(now: Date = Date()) -> NotePage {
    func todo(_ id: String, _ text: String, _ checked: Bool = false) -> Line {
      Line(id: id, kind: .todo, text: text, checked: checked)
    }
    return NotePage(
      id: "sample", title: "Packing list", icon: nil,
      updatedAt: ISO8601DateFormatter().string(from: now),
      lines: [
        todo("1", "Passport", true), todo("2", "Rain jacket"), todo("3", "Camera charger"),
        todo("4", "Book for the ferry"),
      ], todos: 4, done: 1)
  }
}
