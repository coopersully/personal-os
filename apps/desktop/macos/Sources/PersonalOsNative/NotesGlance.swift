import Foundation

// Notes as the widgets read them, and what the two Notes widgets say. Foundation only. A page marked
// private is left out of every list, and shows only where the person chose that page themselves.

struct NoteBrief: Codable, Equatable, Identifiable {
  var id: String
  var title: String
  var icon: String?
  var preview: String
  var isPrivate: Bool
  var isPinned: Bool
  var updatedAt: String
  var name: String { title.isEmpty ? "Untitled" : title }

  private enum Key: String, CodingKey { case id, title, icon, preview, `private`, pinnedAt, updatedAt }
  init(
    id: String, title: String, icon: String? = nil, preview: String = "", isPrivate: Bool = false,
    isPinned: Bool = false, updatedAt: String
  ) {
    (self.id, self.title, self.icon, self.preview) = (id, title, icon, preview)
    (self.isPrivate, self.isPinned, self.updatedAt) = (isPrivate, isPinned, updatedAt)
  }
  init(from decoder: Decoder) throws {
    let c = try decoder.container(keyedBy: Key.self)
    id = try c.decode(String.self, forKey: .id)
    title = String(try c.decode(String.self, forKey: .title).prefix(160))
    icon = try c.decodeIfPresent(String.self, forKey: .icon)
    preview = try c.decodeIfPresent(String.self, forKey: .preview) ?? ""
    isPrivate = try c.decode(Bool.self, forKey: .private)
    isPinned = try c.decodeIfPresent(String.self, forKey: .pinnedAt) != nil
    updatedAt = try c.decode(String.self, forKey: .updatedAt)
  }
  func encode(to encoder: Encoder) throws {
    var c = encoder.container(keyedBy: Key.self)
    try c.encode(id, forKey: .id)
    try c.encode(title, forKey: .title)
    try c.encodeIfPresent(icon, forKey: .icon)
    try c.encode(preview, forKey: .preview)
    try c.encode(isPrivate, forKey: .private)
    if isPinned { try c.encode(updatedAt, forKey: .pinnedAt) }
    try c.encode(updatedAt, forKey: .updatedAt)
  }
}

struct NoteList: Codable, Equatable {
  /// How many are asked for: enough to count a week, and to choose one from.
  static let limit = 30
  static let path = "/v1/notes/pages?view=recent&limit=\(limit)"
  /// The person's own words, looked for in every page they can choose.
  static func path(matching words: String) -> String {
    let safe = CharacterSet.alphanumerics.union(CharacterSet(charactersIn: "-._~"))
    let query = String(words.prefix(200)).addingPercentEncoding(withAllowedCharacters: safe) ?? ""
    return "\(path)&q=\(query)"
  }
  var pages: [NoteBrief]

  static func decode(_ data: Data) throws -> NoteList {
    try JSONDecoder().decode(NoteList.self, from: data)
  }
  var shown: [NoteBrief] { pages.filter { !$0.isPrivate } }
  /// The page a "One note" widget shows until the person picks one.
  var first: NoteBrief? { shown.first(where: \.isPinned) ?? shown.first }
}

/// One page's words, a line for each block.
struct NotePage: Codable, Equatable {
  struct Line: Codable, Equatable, Identifiable {
    enum Kind: String, Codable { case text, heading, bullet, number, todo, quote, code }
    var id: String
    var kind: Kind
    var text: String
    var checked = false
    var indent = 0
    /// Its place in a numbered list.
    var number = 0
  }
  /// More than the largest widget holds.
  static let limit = 40
  var id: String
  var title: String
  var icon: String?
  var updatedAt: String
  var lines: [Line]
  /// Every to-do on the page, listed here or not.
  var todos: Int
  var done: Int
  var name: String { title.isEmpty ? "Untitled" : title }

  static func path(_ id: String) -> String { "/v1/notes/pages/\(id)" }

  static func decode(_ data: Data) throws -> NotePage {
    struct Answer: Decodable { var page: Page }
    struct Page: Decodable {
      var id: String
      var title: String
      var icon: String?
      var updatedAt: String
      var blocks: [Block]
    }
    struct Block: Decodable {
      var id: String
      var type: String
      var text: String?
      var checked: Bool?
      var indent: Int?
    }
    let page = try JSONDecoder().decode(Answer.self, from: data).page
    var numbers: [Int: Int] = [:]
    var lines: [Line] = []
    for block in page.blocks {
      let indent = block.indent ?? 0
      let number = block.type == "number" ? (numbers[indent] ?? 0) + 1 : 0
      numbers = numbers.filter { $0.key < indent }
      if number > 0 { numbers[indent] = number }
      // Tables, dividers and records keep their place on the page itself.
      guard lines.count < limit, let kind = Line.Kind(rawValue: block.type == "toggle" ? "bullet" : block.type),
        let raw = block.text
      else { continue }
      let text = String((kind == .code ? raw : plain(raw)).prefix(400))
        .trimmingCharacters(in: .whitespacesAndNewlines)
      guard !text.isEmpty else { continue }
      lines.append(
        Line(
          id: block.id, kind: kind, text: text, checked: block.checked ?? false, indent: indent,
          number: number))
    }
    let todos = page.blocks.filter { $0.type == "todo" }
    return NotePage(
      id: page.id, title: String(page.title.prefix(160)), icon: page.icon,
      updatedAt: page.updatedAt, lines: lines, todos: todos.count,
      done: todos.filter { $0.checked == true }.count)
  }

  /// A block's words without its Markdown marks. A link keeps only its label.
  static func plain(_ markdown: String) -> String {
    var text = markdown
    for (pattern, kept) in [
      (#"!?\[([^\]]*)\]\([^)]*\)"#, "$1"), (#"(\*\*|~~|==|`)(.+?)\1"#, "$2"),
      (#"(?<![\\\w*])([*_])(\S(?:.*?\S)?)\1(?![\w*])"#, "$2"),
      (#"\\([\\`*_{}\[\]()#+\-.!~=>|])"#, "$1"),
    ] {
      text = text.replacingOccurrences(of: pattern, with: kept, options: .regularExpression)
    }
    return text
  }
}

enum NotesStory {
  /// "Edited today", "Edited Sunday".
  static func edited(
    _ raw: String, now: Date, timeZone: TimeZone = .current, locale: Locale = .current
  ) -> String? {
    MailStory.since(raw, now: now, timeZone: timeZone, locale: locale).map { "Edited \($0)" }
  }

  /// "4 notes this week", or nil when that can't be counted. Never a title.
  static func week(_ list: NoteList, now: Date) -> String? {
    let recent = list.pages.filter {
      parseDate($0.updatedAt).map { now.timeIntervalSince($0) < 7 * 86400 } ?? false
    }.count
    guard recent > 0, recent < NoteList.limit else { return nil }
    return recent == 1 ? "1 note this week" : "\(recent) notes this week"
  }

  static func none(stale: Bool) -> WidgetStory {
    WidgetStory(
      title: "No notes yet", detail: "What you write in Notes shows here.",
      note: stale ? "May be outdated" : nil, sky: .notes,
      art: { canvas, _ in WidgetArt.pages(canvas, lines: [], behind: 0) })
  }

  /// `small` names the latest note; the larger sizes list it with the ones before it.
  static func recent(
    _ list: NoteList, stale: Bool, now: Date, small: Bool, hidden: Bool = false,
    timeZone: TimeZone = .current, locale: Locale = .current
  ) -> WidgetStory {
    let notes = list.shown
    guard let first = notes.first else {
      return none(stale: stale)
    }
    var story = WidgetStory(
      title: small && !hidden ? first.name : week(list, now: now) ?? "Your latest notes",
      detail: edited(first.updatedAt, now: now, timeZone: timeZone, locale: locale),
      note: stale ? "May be outdated" : nil, sky: .notes, detailLines: 1,
      titleIsPrivate: small && !hidden)
    // The page has a line for each line the note starts with, and no words.
    let lines = hidden ? [] : WidgetArt.pageLines(first.preview)
    let behind = min(2, notes.count - 1)
    story.art = { canvas, _ in WidgetArt.pages(canvas, lines: lines, behind: behind) }
    return story
  }

  /// "3 of 5 done", for a page with to-dos.
  static func progress(_ page: NotePage) -> String? {
    page.todos == 0 ? nil : "\(page.done) of \(page.todos) done"
  }
  static func one(
    _ page: NotePage, stale: Bool, now: Date, hidden: Bool = false, timeZone: TimeZone = .current,
    locale: Locale = .current
  ) -> WidgetStory {
    WidgetStory(
      title: hidden ? "Your note" : page.name,
      detail: progress(page)
        ?? edited(page.updatedAt, now: now, timeZone: timeZone, locale: locale),
      note: stale ? "May be outdated" : nil, sky: .notes, detailLines: 1, titleIsPrivate: !hidden,
      art: { canvas, _ in
        WidgetArt.pages(
          canvas,
          lines: hidden ? [] : WidgetArt.pageLines(page.lines.map(\.text).joined(separator: "\n")),
          behind: 0)
      })
  }
}
