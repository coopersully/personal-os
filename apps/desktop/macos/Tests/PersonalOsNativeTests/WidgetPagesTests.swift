import XCTest

@testable import PersonalOsNative

/// Habits, Notes and All of nohmi: what those widgets read, keep and say.
final class WidgetPagesTests: XCTestCase {
  private let now = parseDate("2027-01-13T14:48:00Z")!
  private let zone = TimeZone(identifier: "America/New_York")!
  private let locale = Locale(identifier: "en_US")

  // MARK: Reading

  private func cache() -> WidgetAnswerCache {
    let folder = FileManager.default.temporaryDirectory.appendingPathComponent(UUID().uuidString)
    addTeardownBlock { try? FileManager.default.removeItem(at: folder) }
    return WidgetAnswerCache(container: folder)
  }
  private func show(_ read: WidgetRead<[String]>) -> String {
    switch read {
    case .ready(let value, let stale): return value.joined() + (stale ? " old" : "")
    case .failed(let failure): return "\(failure)"
    }
  }

  func testAnOldAnswerIsShownOnlyToThePersonWhoReadIt() async {
    let cache = cache()
    var person: String? = "ana"
    var failure: WidgetReadFailure?
    let reader = WidgetReader<[String]>(name: "notes", identity: { person }, cache: cache) { who in
      if let failure { throw failure }
      return ["for \(who)"]
    }
    var read = await reader.load(for: reader.identity())
    XCTAssertEqual(show(read), "for ana")
    failure = .unavailable
    read = await reader.load(for: reader.identity())
    XCTAssertEqual(show(read), "for ana old")
    person = "ben"
    read = await reader.load(for: reader.identity())
    XCTAssertEqual(show(read), "unavailable")
    // Losing access removes what was kept.
    person = "ana"
    failure = .noAccess
    read = await reader.load(for: reader.identity())
    XCTAssertEqual(show(read), "noAccess")
    failure = .unavailable
    read = await reader.load(for: reader.identity())
    XCTAssertEqual(show(read), "unavailable")
  }

  func testSigningOutClearsEveryAnswer() async throws {
    let cache = cache()
    try cache.write(["a"], "habits", identity: "ana")
    try cache.write(["b"], "notes", identity: "ana")
    let read = await WidgetReader<[String]>(name: "notes", identity: { nil }, cache: cache) { _ in
      XCTFail("Nobody to read for")
      return []
    }.load(for: nil)
    XCTAssertEqual(show(read), "signedOut")
    XCTAssertNil(cache.read("habits", identity: "ana") as [String]?)
  }

  func testAnAnswerThatArrivesAfterASwitchIsDropped() async {
    let cache = cache()
    var person = "ana"
    let read = await WidgetReader<[String]>(name: "notes", identity: { person }, cache: cache) {
      who in
      person = "ben"
      return [who]
    }.load(for: "ana")
    XCTAssertEqual(show(read), "signedOut")
    XCTAssertNil(cache.read("notes", identity: "ana") as [String]?)
  }

  func testASwitchRemovesOnlyWhatThePersonWhoLeftHadRead() async throws {
    let cache = cache()
    try cache.write(["old"], "habits", identity: "ana")
    var person = "ana"
    let read = await WidgetReader<[String]>(name: "notes", identity: { person }, cache: cache) {
      who in
      person = "ben"
      try cache.write(["for ben"], "notes", identity: "ben")
      return [who]
    }.load(for: "ana")
    XCTAssertEqual(show(read), "signedOut")
    XCTAssertNil(cache.read("habits", identity: "ana") as [String]?)
    XCTAssertEqual(cache.read("notes", identity: "ben"), ["for ben"])
  }

  func testAnAnswerIsNeverReadAsSomeoneElse() async {
    let read = await WidgetReader<[String]>(name: "notes", identity: { "ben" }, cache: cache()) {
      XCTFail("Read for \($0), to be shown as Ana's")
      return []
    }.load(for: "ana")
    XCTAssertEqual(show(read), "signedOut")
  }

  func testAWorkspaceTurnedOffForWidgetsIsNeitherReadNorKept() async throws {
    let cache = cache()
    try cache.write(["kept"], "habits", identity: "ana")
    var isOff = true
    var asked = 0
    let reader = WidgetReader<[String]>(
      name: "habits", identity: { "ana" }, cache: cache, closed: { isOff ? .turnedOff : nil }
    ) { _ in
      asked += 1
      isOff = true
      return ["fresh"]
    }
    var read = await reader.load(for: reader.identity())
    XCTAssertEqual(show(read), "turnedOff")
    XCTAssertEqual(asked, 0)
    XCTAssertNil(cache.read("habits", identity: "ana") as [String]?)
    // Turned off while the answer was on its way.
    isOff = false
    read = await reader.load(for: reader.identity())
    XCTAssertEqual(show(read), "turnedOff")
    XCTAssertEqual(asked, 1)
    XCTAssertNil(cache.read("habits", identity: "ana") as [String]?)
  }

  func testOnlyAPreviewIsShownToNobody() {
    let read = WidgetRead.ready(["mine"], stale: false)
    XCTAssertEqual(show(read.shown(readFor: "ana", signedIn: "ana", isPreview: false)), "mine")
    XCTAssertEqual(show(read.shown(readFor: "ana", signedIn: "ben", isPreview: false)), "signedOut")
    XCTAssertEqual(show(read.shown(readFor: nil, signedIn: nil, isPreview: false)), "signedOut")
    XCTAssertEqual(show(read.shown(readFor: nil, signedIn: nil, isPreview: true)), "mine")
  }

  func testAnOldEmptyAnswerSaysItMayBeOutdated() {
    let empty = HabitWeek(habits: [])
    XCTAssertEqual(HabitsStory(week: empty, now: now, stale: true).story().note, "May be outdated")
    XCTAssertNil(HabitsStory(week: empty, now: now).story().note)
    let notes = NotesStory.recent(NoteList(pages: []), stale: true, now: now, small: false)
    XCTAssertEqual(notes.note, "May be outdated")
    XCTAssertNil(NotesStory.none(stale: false).note)
  }

  func testASearchForANoteKeepsThePersonsWords() {
    XCTAssertEqual(
      NoteList.path(matching: "a&b +c"),
      "/v1/notes/pages?view=recent&limit=30&q=a%26b%20%2Bc")
  }

  // MARK: Habits

  private func habit(
    _ name: String, _ states: [String], target: Int = 5, kind: String = "yes_no",
    flags: String = #""sensitive":false,"paused":false,"archived":false"#
  ) -> String {
    let days = states.enumerated().map {
      #"{"date":"2027-01-\#(11 + $0.offset)","state":"\#($0.element)"}"#
    }.joined(separator: ",")
    let done = states.filter { $0 == "logged" }.count
    return #"{"id":"\#(name)","name":"\#(name)","kind":"\#(kind)","daysPerWeek":\#(target),\#(flags),"#
      + #""week":{"timeZone":"America/New_York","completed":\#(done),"days":[\#(days)]}}"#
  }
  private func week(_ habits: String...) throws -> HabitWeek {
    try HabitWeek.decode(Data(#"{"habits":[\#(habits.joined(separator: ","))]}"#.utf8))
  }
  private let rest = ["upcoming", "upcoming", "upcoming", "upcoming"]

  func testPrivatePausedAndArchivedHabitsNeverReachAWidget() throws {
    let open = ["open", "open", "open"] + rest
    let read = try week(
      habit("Walk", open),
      habit("A", open, flags: #""sensitive":true,"paused":false,"archived":false"#),
      habit("B", open, flags: #""sensitive":false,"paused":true,"archived":false"#),
      habit("C", open, flags: #""sensitive":false,"paused":false,"archived":true"#))
    XCTAssertEqual(read.habits.map(\.name), ["Walk"])
  }

  func testHabitsAskOnlyForWhatIsStillWorthDoingToday() throws {
    let read = try week(
      habit("Walk", ["logged", "open", "open"] + rest),
      habit("Read", ["logged", "logged", "logged"] + rest),
      // Its two days are done, so today asks nothing.
      habit("Run", ["logged", "logged", "open"] + rest, target: 2))
    let habits = HabitsStory(week: read, now: now)
    XCTAssertEqual(habits.left.map(\.name), ["Walk"])
    XCTAssertEqual(habits.rows.map(\.habit.name), ["Walk", "Read", "Run"])
    XCTAssertEqual(habits.count, "One habit left today")
    XCTAssertEqual(habits.stones.map(\.letter), ["M", "T", "W", "T", "F", "S", "S"])
    XCTAssertEqual(habits.stones[0].share, 1)
    XCTAssertTrue(habits.stones[2].isToday)
    XCTAssertTrue(habits.stones[3].isAhead)
    let story = habits.story()
    XCTAssertEqual(story.detail, "Walk")
    XCTAssertTrue(story.detailIsPrivate)
    XCTAssertNil(habits.story(hidden: true).detail)
  }

  func testAnOldOrFinishedWeekIsNeverClear() throws {
    let done = try week(habit("Walk", ["logged", "logged", "logged"] + rest))
    XCTAssertEqual(HabitsStory(week: done, now: now).story().title, "Habits are done for today")
    let old = HabitsStory(week: done, now: now, stale: true).story()
    XCTAssertEqual(old.title, "Habits when last checked")
    XCTAssertEqual(old.sky, .fog)
    let later = now.addingTimeInterval(7 * 86400)
    XCTAssertNil(done.today(later))
    XCTAssertEqual(HabitsStory(week: done, now: later).story().title, "A new week has started")
    XCTAssertEqual(HabitsStory(week: HabitWeek(habits: []), now: now).story().title, "No habits yet")
  }

  // MARK: Notes

  private func notes(_ rows: String...) throws -> NoteList {
    try NoteList.decode(Data(#"{"pages":[\#(rows.joined(separator: ","))],"nextOffset":null}"#.utf8))
  }
  private func note(_ title: String, _ day: String, pinned: Bool = false, secret: Bool = false)
    -> String
  {
    #"{"id":"\#(title)","title":"\#(title)","icon":null,"preview":"One line","private":\#(secret),"#
      + #""pinnedAt":\#(pinned ? #""2027-01-01T00:00:00Z""# : "null"),"updatedAt":"\#(day)T12:00:00Z"}"#
  }

  func testAPrivateNoteIsNeverListed() throws {
    let list = try notes(
      note("Diary", "2027-01-13", secret: true), note("Trip", "2027-01-12"),
      note("House", "2027-01-02", pinned: true))
    XCTAssertEqual(list.shown.map(\.name), ["Trip", "House"])
    XCTAssertEqual(list.first?.name, "House")
    let small = NotesStory.recent(
      list, stale: false, now: now, small: true, timeZone: zone, locale: locale)
    XCTAssertEqual(small.title, "Trip")
    XCTAssertTrue(small.titleIsPrivate)
    XCTAssertEqual(NotesStory.week(list, now: now), "2 notes this week")
    let hidden = NotesStory.recent(list, stale: false, now: now, small: true, hidden: true)
    XCTAssertEqual(hidden.title, "2 notes this week")
    // What the cache keeps reads back the same.
    let again = try NoteList.decode(JSONEncoder().encode(list))
    XCTAssertEqual(again.shown.map(\.isPinned), [false, true])
  }

  func testAPagesWordsLoseTheirMarkdown() {
    XCTAssertEqual(NotePage.plain("**Bold** and *soft*"), "Bold and soft")
    XCTAssertEqual(NotePage.plain("See [the plan](https://x.example/a)"), "See the plan")
    XCTAssertEqual(NotePage.plain("`code` ~~gone~~ ==kept=="), "code gone kept")
    XCTAssertEqual(NotePage.plain("snake_case_name and 2 * 3 * 4"), "snake_case_name and 2 * 3 * 4")
    XCTAssertEqual(NotePage.plain(#"A \*star\*"#), "A *star*")
  }

  func testAPageCountsItsToDosAndNumbersItsLists() throws {
    let page = try NotePage.decode(
      Data(
        #"""
        {"page":{"id":"p","title":"","icon":null,"updatedAt":"2027-01-13T12:00:00Z","blocks":[
        {"id":"1","type":"number","text":"First","indent":0},
        {"id":"2","type":"number","text":"Second","indent":0},
        {"id":"3","type":"divider"},
        {"id":"4","type":"number","text":"Again","indent":0},
        {"id":"5","type":"todo","text":"Paint","checked":true,"indent":0},
        {"id":"6","type":"todo","text":"","checked":false,"indent":0}]}}
        """#.utf8))
    XCTAssertEqual(page.name, "Untitled")
    XCTAssertEqual(page.lines.map(\.number), [1, 2, 1, 0])
    XCTAssertEqual(NotesStory.progress(page), "1 of 2 done")
    let story = NotesStory.one(page, stale: false, now: now, hidden: true)
    XCTAssertEqual(story.title, "Your note")
  }

  func testAPageIsDrawnFromItsOwnLines() {
    XCTAssertEqual(WidgetArt.pageLines(String(repeating: "a", count: 51)), [1, 0.5])
    XCTAssertEqual(WidgetArt.pageLines("a\n\nb").count, 2)
    XCTAssertTrue(WidgetArt.pageLines("").isEmpty)
  }

  // MARK: All of nohmi

  private func glance(
    _ change: (inout TodayGlance) -> Void = { _ in }
  ) -> TodayGlance {
    var glance = TodayGlance(
      version: 1, verdict: .init(kind: .needsYou, count: 3, lastCheckedAt: "2027-01-13T14:45:00Z"),
      needsYou: ["Renew passport", "Call mom"].map {
        TodayGlanceItem(
          id: $0, workspace: "tasks", kind: "task", recordId: $0, title: $0, context: nil,
          urgency: "due_today", at: nil, path: "/tasks", action: "complete", reason: nil)
      }, checklist: [],
      nextEvent: .init(
        recordId: "e", title: "Design review", startsAt: "2027-01-13T15:30:00Z",
        endsAt: "2027-01-13T16:15:00Z", path: "/calendar"), handledCount: 0,
      sources: ["tasks", "calendar", "mail", "finances"].map {
        .init(workspace: $0, coverage: "covered", checkedAt: nil)
      }, agentConnected: true, timeZone: "America/New_York",
      generatedAt: "2027-01-13T14:45:00Z", eventsLeft: 1)
    glance.more = [.init(workspace: "tasks", count: 1)]
    change(&glance)
    return glance
  }

  func testEachWorkspaceSaysItsOneThing() {
    let lines = WorkspaceLine.lines(glance(), now: now)
    XCTAssertEqual(lines.map(\.workspace), ["calendar", "tasks", "mail", "finances"])
    XCTAssertEqual(lines.map(\.count), [0, 3, 0, 0])
    XCTAssertTrue(lines[0].words.hasPrefix("Design review at"))
    XCTAssertEqual(lines[1].words, "Renew passport")
    XCTAssertEqual(lines[2].words, "Nobody\u{2019}s waiting")
  }

  func testQuestionsPastTheListedRowsAreCountedOnce() {
    let asked = glance {
      $0.verdict.count = 5
      $0.decisions = ["Renew passport", "Old list", "Older list"].map {
        TodayGlanceDecision(id: $0, workspace: "tasks", kind: "agent_decision")
      }
    }
    let lines = WorkspaceLine.lines(asked, now: now)
    XCTAssertEqual(lines.map(\.count), [0, 5, 0, 0])
    XCTAssertEqual(asked.filtered(workspaces: ["mail"]).decisions, [])
    XCTAssertEqual(asked.filtered(workspaces: ["tasks"]).decisions?.count, 3)
  }

  func testATotalNobodyCouldCheckIsNotZero() {
    XCTAssertNotEqual(WidgetArt.Lock.total(nil, []), WidgetArt.Lock.total(0, []))
    XCTAssertNotEqual(WidgetArt.Lock.unknown, WidgetArt.Lock.check)
  }

  func testAWorkspaceThatWasNotCheckedIsNeverClear() {
    let partial = glance {
      $0.sources[2].coverage = "stale"
      $0.sources[3].coverage = "not_connected"
    }
    let lines = WorkspaceLine.lines(partial, now: now)
    XCTAssertEqual(lines.map(\.workspace), ["calendar", "tasks", "mail"])
    XCTAssertNil(lines[2].count)
    // Rows this widget may not show: an empty workspace proves nothing.
    let filtered = glance { $0.verdict.count = 9 }
    XCTAssertNil(WorkspaceLine.lines(filtered, now: now)[2].count)
    XCTAssertTrue(WorkspaceLine.lines(glance(), now: now, stale: true).allSatisfy { $0.count == nil })
    XCTAssertEqual(
      WorkspacesStory.small(lines, partial, now: now, stale: true).sky, .fog)
  }

  // MARK: Every size

  /// Nothing is placed by a number that isn't one, on any canvas the widgets come in.
  func testEveryDrawingFitsEverySize() {
    let canvases = [ArtCanvas(width: 170), ArtCanvas(width: 364), ArtCanvas(width: 364, height: 382)]
    let stones = ["M", "T"].map {
      WidgetArt.DayStone(letter: $0, share: 0.5, isToday: false, isAhead: false)
    }
    for canvas in canvases {
      for marks in [
        WidgetArt.week(stones, canvas), WidgetArt.week([], canvas),
        WidgetArt.pages(canvas, lines: [1, 0.4], behind: 2),
        WidgetArt.discs(
          WorkspaceLine.discs(WorkspaceLine.lines(glance(), now: now)), canvas, ink: .ink,
          plain: false),
      ] {
        XCTAssertNil("\(marks)".range(of: #"\b(nan|inf)\b"#, options: .regularExpression))
      }
    }
  }
}
