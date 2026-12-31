import XCTest

@testable import PersonalOsNative

/// What the Decisions widget reads, keeps and says.
final class OpenDecisionsTests: XCTestCase {
  private func row(_ workspace: String, _ count: Int, _ question: String? = nil, read: Bool = true)
    -> OpenDecisions.Workspace
  {
    .init(
      workspace: workspace, coverage: read ? "covered" : "failed", count: count,
      front: question.map {
        .init(id: $0, question: $0, detail: nil, path: "/\(workspace)/decisions")
      })
  }
  private func story(_ rows: [OpenDecisions.Workspace], stale: Bool = false) -> DecisionsStory {
    DecisionsStory(decisions: OpenDecisions(workspaces: rows), stale: stale)
  }
  private var three: [OpenDecisions.Workspace] {
    [row("calendar", 1, "Move it?"), row("mail", 2, "Reply?"), row("tasks", 0)]
  }

  func testReadsTheAnswerAndLeavesOutWhatTheAccountCannotOpen() throws {
    let data = Data(
      """
      {"decisions":{"version":1,"generatedAt":"2027-01-13T14:48:00Z","workspaces":[
      {"workspace":"mail","coverage":"covered","count":2,"front":{"id":"a","question":"Reply to Dana?",
      "detail":null,"path":"/mail/decisions"}},
      {"workspace":"tasks","coverage":"no_access","count":0,"front":null}]}}
      """.utf8)
    let decisions = try OpenDecisions.decode(data)
    XCTAssertEqual(decisions.workspaces.map(\.workspace), ["mail"])
    XCTAssertEqual(decisions.workspaces[0].front?.path, "/mail/decisions")
  }

  func testAWorkspaceTurnedOffForWidgetsLeavesNothingBehind() {
    let all = OpenDecisions(workspaces: three)
    XCTAssertEqual(all.only(nil), all)
    let kept = all.only(["calendar"])
    XCTAssertEqual(kept.workspaces.map(\.workspace), ["calendar"])
    XCTAssertEqual(kept.turnedOff, ["mail", "tasks"])
    XCTAssertEqual(kept.only(["calendar"]), kept)
    XCTAssertEqual(DecisionsStory(decisions: kept).title, "1 decision")
    XCTAssertNil(DecisionsStory(decisions: kept).story().note)
    let none = DecisionsStory(decisions: all.only(["tasks"]))
    XCTAssertEqual(none.title, "No decisions so far")
    XCTAssertEqual(none.story().detail, "2 workspaces are off for widgets")
  }

  func testCountsEveryDecisionAndShowsOnlyTheOneInFront() {
    let said = story(three)
    XCTAssertEqual(said.title, "3 decisions")
    XCTAssertEqual(said.front?.question.question, "Move it?")
    XCTAssertEqual(said.discs.map(\.name), ["Calendar", "Mail"])
    let small = said.story()
    XCTAssertEqual(small.detail, "Move it?")
    XCTAssertTrue(small.detailIsPrivate)
    XCTAssertEqual(small.sky, .calendar)
    XCTAssertFalse(small.redactedLabel.contains("Move it?"))
    XCTAssertNil(said.story(hidden: true).detail, "a locked iPhone gets the count alone")
  }

  func testTheEdgesBehindAreTheNextDecisions() {
    let (mail, calendar) = (WorkspaceLine.color("mail"), WorkspaceLine.color("calendar"))
    XCTAssertEqual(story([row("mail", 1, "A?")]).behind, [])
    XCTAssertEqual(story([row("mail", 2, "A?")]).behind, [mail])
    XCTAssertEqual(story([row("mail", 9, "A?")]).behind, [mail, mail])
    XCTAssertEqual(story([row("mail", 2, "A?"), row("calendar", 1, "B?")]).behind, [calendar, mail])
  }

  func testSaysAllDecidedOnlyWhenEverythingWasReadNow() {
    let quiet = [row("mail", 0), row("tasks", 0)]
    XCTAssertEqual(story(quiet).title, "All decided")
    XCTAssertTrue(story(quiet).isClear)
    let old = story(quiet, stale: true)
    XCTAssertEqual(old.title, "Decisions when last checked")
    XCTAssertEqual(old.story().sky, .fog)
    XCTAssertEqual(old.story().detail, "May be outdated")
    let missed = story([row("mail", 0, read: false), row("tasks", 0)])
    XCTAssertEqual(missed.title, "No decisions so far")
    XCTAssertEqual(missed.story().detail, "Couldn\u{2019}t check Mail")
    let some = story([row("mail", 1, "A?", read: false)])
    XCTAssertEqual(some.title, "1 decision")
    XCTAssertEqual(some.story().note, "Couldn\u{2019}t check Mail")
    XCTAssertEqual(story(three, stale: true).story().sky, .fog)
  }

  func testDrawingsStayInsideTheirCanvas() {
    let mail = WorkspaceLine.color("mail")
    for canvas in [ArtCanvas(width: 170), ArtCanvas(width: 364, height: 382)] {
      let shapes = WidgetArt.cards(canvas, color: mail, behind: [mail, mail], plain: false)
      XCTAssertEqual(shapes.count, 6)
      for case .fill(let path) in shapes.map(\.shape) {
        for case .line(let point) in path.steps {
          XCTAssertTrue((0...canvas.width).contains(point.x) && (0...canvas.height).contains(point.y))
        }
      }
    }
  }
}
