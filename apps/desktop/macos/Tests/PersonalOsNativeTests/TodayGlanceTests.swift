import XCTest

@testable import PersonalOsNative

final class TodayGlanceTests: XCTestCase {
  let now = parseDate("2026-12-07T15:00:00Z")!

  func payload(
    version: Int = 1, kind: String = "needs_you", count: Int = 2,
    lastCheckedAt: String = "\"2026-12-07T14:55:00Z\"", leaveBy: String = "null",
    extra: String = "", generatedAt: String = "2026-12-07T14:58:00Z",
    sources: String = """
    [{"workspace":"tasks","coverage":"covered","checkedAt":"2026-12-07T14:55:00Z"},
     {"workspace":"mail","coverage":"not_connected","checkedAt":null}]
    """
  ) -> Data {
    Data(
      """
      {"version":\(version),\(extra)
       "verdict":{"kind":"\(kind)","count":\(count),"lastCheckedAt":\(lastCheckedAt)},
       "needsYou":[
         {"id":"task:t1","workspace":"tasks","kind":"task","recordId":"t1","title":"Pay rent",
          "context":"Overdue since Friday","urgency":"overdue","at":"2026-12-05T17:00:00Z",
          "path":"/tasks?task=t1","action":"complete","reason":null,"futureField":{"x":1}},
         {"id":"reminder:r1","workspace":"tasks","kind":"reminder","recordId":"r1",
          "title":"Call Dana","context":null,"urgency":"due_today","at":null,
          "path":"/tasks?reminder=r1","action":"complete","reason":null},
         {"id":"mail:m1","workspace":"mail","kind":"mail_thread","recordId":"m1",
          "title":"Lease renewal","context":"From Sam · waiting 2 days","urgency":"due_today",
          "at":null,"path":"/mail?thread=m1","action":"open","reason":null}
       ],
       "checklist":[{"id":"task:c1","recordId":"c1","kind":"task","title":"Stretch","done":false,
                     "path":"/tasks?task=c1"}],
       "nextEvent":{"recordId":"e1","title":"Standup","startsAt":"2026-12-07T16:00:00Z",
                    "endsAt":"2026-12-07T16:30:00Z","location":null,"leaveBy":\(leaveBy),
                    "path":"/calendar?event=e1"},
       "money":{"text":"$420 left to spend this month","path":"/finances"},
       "handledCount":4,
       "sources":\(sources),
       "agentConnected":false,"timeZone":"America/New_York","generatedAt":"\(generatedAt)"}
      """.utf8)
  }

  func glance(_ data: Data) throws -> TodayGlance { try XCTUnwrap(TodayGlance.decode(data)) }

  private func widgetStore() throws -> WidgetSnapshotFileStore {
    let directory = FileManager.default.temporaryDirectory.appendingPathComponent(UUID().uuidString)
    try FileManager.default.createDirectory(at: directory, withIntermediateDirectories: true)
    addTeardownBlock { try FileManager.default.removeItem(at: directory) }
    return WidgetSnapshotFileStore(container: directory)
  }

  private func widgetSample() throws -> NativeSnapshot {
    let g = try glance(payload(count: 3))
    return NativeSnapshot(
      schemaVersion: 1, serverUrl: "https://api.example.com", accountId: "a",
      generatedAt: g.generatedAt, timeZone: g.timeZone, tasks: [], reminders: [], events: [],
      financeSummary: nil, stale: false, todayGlance: LenientTodayGlance(g)
    ).widgetSnapshot(workspaces: ["tasks", "reminders", "mail", "finances"])
  }

  func testBriefingRecordLinksKeepTheOriginAccountAndNestedQuery() throws {
    var snapshot = try widgetSample()
    snapshot.accountId = "a+b"
    for path in [
      "/tasks?task=t1", "/tasks?reminder=r1", "/mail?thread=m%2B1&filter=two+words",
      "/calendar?event=e1", "/finances", "/reviews",
    ] {
      let url = snapshot.briefingURL(path)
      XCTAssertEqual(url.scheme, "nohmi")
      XCTAssertEqual(url.host, "open")
      XCTAssertFalse(url.absoluteString.contains("+"))
      let parts = try XCTUnwrap(URLComponents(url: url, resolvingAgainstBaseURL: false)?.queryItems)
      XCTAssertEqual(
        parts,
        [
          URLQueryItem(name: "path", value: path),
          URLQueryItem(name: "serverUrl", value: snapshot.serverUrl),
          URLQueryItem(name: "accountId", value: snapshot.accountId),
        ])
    }
  }

  func testFailedReplacementCannotLeavePreviousPrivateWidgetData() throws {
    let store = try widgetStore()
    let previous = try widgetSample()
    try store.write(previous)
    XCTAssertNotNil(store.read()?.glance?.money)
    var replacement = previous.widgetSnapshot(workspaces: ["tasks"])
    replacement.tasks = [
      WorkItem(
        id: "big", title: String(repeating: "a", count: 256 * 1024), dueAt: nil,
        status: "open", completedAt: nil)
    ]
    XCTAssertThrowsError(try store.write(replacement))
    XCTAssertNil(store.read()?.glance?.money)
    XCTAssertNil(store.read()?.glance?.needsYou.first { $0.workspace == "mail" })
    try store.write(previous.widgetSnapshot(workspaces: ["tasks"]))
    XCTAssertEqual(store.read()?.glance?.needsYou.map(\.id), ["task:t1"])
  }

  func testConfirmedCompletionUpdatesOnlyTheMatchingWidgetBriefing() throws {
    let store = try widgetStore()
    let sample = try widgetSample()
    try store.write(sample)
    var other = sample
    other.accountId = "another"
    try store.removeCompleted(id: "t1", kind: "task", from: other)
    try store.removeCompleted(id: "t1", kind: "reminder", from: sample)
    XCTAssertEqual(store.read()?.glance, sample.glance)
    try store.removeCompleted(id: "t1", kind: "task", from: sample)
    try store.removeCompleted(id: "t1", kind: "task", from: sample)
    let latest = try XCTUnwrap(store.read())
    XCTAssertEqual(latest.glance?.needsYou.map(\.id), ["reminder:r1", "mail:m1"])
    XCTAssertEqual(latest.glance?.verdict.count, 2)
    XCTAssertTrue(latest.glanceStale)
    XCTAssertFalse(latest.stale)
    try store.removeCompleted(id: "r1", kind: "reminder", from: sample)
    XCTAssertEqual(store.read()?.glance?.needsYou.map(\.id), ["mail:m1"])
    try store.removeCompleted(id: "c1", kind: "task", from: sample)
    XCTAssertEqual(store.read()?.glance?.checklist.first?.done, true)
    XCTAssertEqual(store.read()?.glance?.verdict.count, 1)
  }

  func testLateCompletionCannotRemoveAReopenedBriefingRow() throws {
    let store = try widgetStore()
    let original = try widgetSample()
    var reopened = original
    reopened.generatedAt = "2026-12-07T15:01:00Z"
    try store.write(reopened)
    try store.removeCompleted(id: "t1", kind: "task", from: original)
    XCTAssertEqual(store.read()?.glance, reopened.glance)
    XCTAssertEqual(store.read()?.glanceStale, false)
    // A newly published glance can accompany the same daily brief.
    reopened.generatedAt = original.generatedAt
    reopened.todayGlance?.value?.generatedAt = "2026-12-07T15:01:00Z"
    try store.write(reopened)
    try store.removeCompleted(id: "t1", kind: "task", from: original)
    XCTAssertEqual(store.read()?.glance, reopened.glance)
    XCTAssertEqual(store.read()?.glanceStale, false)
  }

  func testDecodesVersionOneWithUnknownFieldsAndNullLeaveBy() throws {
    let g = try glance(payload(extra: "\"newTopLevel\":[1,2],"))
    XCTAssertEqual(
      g.verdict,
      TodayGlanceVerdict(kind: .needsYou, count: 2, lastCheckedAt: "2026-12-07T14:55:00Z"))
    XCTAssertEqual(g.needsYou.map(\.id), ["task:t1", "reminder:r1", "mail:m1"])
    XCTAssertNil(g.nextEvent?.leaveBy)
    XCTAssertNil(g.needsYou[1].context)
    XCTAssertEqual(g.handledCount, 4)
    XCTAssertEqual(TodayGlanceText.nextEventWhen(g.nextEvent!, timeZone: g.timeZone), "11:00 AM")
    let leaving = try glance(payload(leaveBy: "\"2026-12-07T15:40:00Z\""))
    XCTAssertEqual(
      TodayGlanceText.nextEventWhen(leaving.nextEvent!, timeZone: leaving.timeZone),
      "Leave by 10:40 AM")
  }

  func testRejectsOtherVersionsAndMalformedPayloads() {
    XCTAssertNil(TodayGlance.decode(payload(version: 2)))
    XCTAssertNil(TodayGlance.decode(payload(lastCheckedAt: "42")))
    XCTAssertNil(TodayGlance.decode(Data("{\"version\":2}".utf8)))
    XCTAssertNil(TodayGlance.decode(Data("not json".utf8)))
  }

  func testSnapshotToleratesAnUnsupportedGlanceWithoutLosingTheRest() throws {
    func snapshot(_ glance: String) throws -> NativeSnapshot {
      try JSONDecoder().decode(
        NativeSnapshot.self,
        from: Data(
          """
          {"schemaVersion":1,"serverUrl":"https://api.example.com","accountId":"a",
           "generatedAt":"2026-12-07T14:58:00Z","timeZone":"America/New_York","tasks":[],
           "reminders":[],"events":[],"financeSummary":null,"stale":false\(glance)}
          """.utf8))
    }
    XCTAssertNil(try snapshot("").glance)
    XCTAssertNil(try snapshot(",\"todayGlance\":null").glance)
    XCTAssertNil(try snapshot(",\"todayGlance\":{\"version\":2,\"verdict\":{}}").glance)
    let current = try snapshot(",\"todayGlance\":" + String(decoding: payload(), as: UTF8.self))
    XCTAssertEqual(current.glance?.verdict.count, 2)
    // The stored widget file round-trips the glance.
    let stored = try JSONDecoder().decode(NativeSnapshot.self, from: JSONEncoder().encode(current))
    XCTAssertEqual(stored.glance, current.glance)
  }

  func testVerdictLineMirrorsTheServer() {
    let zone = "America/New_York"
    func line(
      _ kind: TodayGlanceVerdict.Kind, _ count: Int = 0, _ at: String? = nil,
      unchecked: String? = nil, now: Date? = nil
    ) -> String {
      TodayGlanceText.verdictLine(
        .init(kind: kind, count: count, lastCheckedAt: at, uncheckedWorkspace: unchecked),
        timeZone: zone, now: now ?? self.now)
    }
    XCTAssertEqual(line(.needsYou, 1), "1 thing needs you")
    XCTAssertEqual(line(.needsYou, 3), "3 things need you")
    XCTAssertEqual(line(.clear), "You're clear")
    XCTAssertEqual(line(.notSetUp), "Set up a workspace to start your briefing")
    XCTAssertEqual(line(.noAccess), "nohmi can't see your workspaces from here")
    XCTAssertEqual(line(.stale, 2, "2026-12-07T11:10:00Z"), "Last checked 6:10")
    XCTAssertEqual(line(.stale, 0, "2026-12-07T17:05:00.123Z"), "Last checked 12:05")
    let dec8 = parseDate("2026-12-08T12:00:00Z")!
    XCTAssertEqual(line(.stale, 0, "2026-12-08T05:05:00Z", now: dec8), "Last checked 12:05")
    // Earlier days are named in the person's zone: 01:10Z on Dec 8 is still Dec 7 in New York.
    XCTAssertEqual(
      line(.stale, 0, "2026-12-08T01:10:00Z", now: dec8), "Last checked yesterday 8:10")
    XCTAssertEqual(
      line(.stale, 0, "2026-12-07T11:10:00Z", now: dec8), "Last checked yesterday 6:10")
    XCTAssertEqual(
      line(.stale, 0, "2026-12-07T11:10:00Z", now: parseDate("2026-12-09T15:00:00Z")!),
      "Last checked Dec 7 6:10")
    XCTAssertEqual(line(.stale), "Not checked yet")
    XCTAssertEqual(line(.stale, unchecked: "mail"), "Couldn't check Mail")
    XCTAssertEqual(line(.unknown, unchecked: "finances"), "Couldn't check Finances")
  }

  func testNoAccessUncheckedAndFutureKindsDecodeSafely() throws {
    let noAccess = try glance(
      payload(
        kind: "no_access", count: 0, lastCheckedAt: "null",
        sources: "[{\"workspace\":\"mail\",\"coverage\":\"no_access\",\"checkedAt\":null}]"))
    XCTAssertEqual(noAccess.verdict.kind, .noAccess)
    // Aging or a host failure never turns no_access into "Last checked".
    XCTAssertEqual(
      noAccess.effectiveVerdict(now: now.addingTimeInterval(7200), hostStale: true).kind, .noAccess)
    let menu = TodayMenuModel.make(glance: noAccess, hostStale: true, now: now)
    XCTAssertEqual(menu.title, "")
    XCTAssertEqual(menu.top.first, .text("nohmi can't see your workspaces from here"))
    XCTAssertFalse(menu.top.contains { $0.text.hasSuffix("more in nohmi") })

    let unchecked = try glance(
      payload(
        kind: "stale", lastCheckedAt: "null",
        extra: "\"uncheckedNote\":1,"))
    XCTAssertNil(unchecked.verdict.uncheckedWorkspace)
    var mail = unchecked
    mail.verdict.uncheckedWorkspace = "mail"
    let decodedMail = try glance(JSONEncoder().encode(mail))
    XCTAssertEqual(decodedMail.verdict.uncheckedWorkspace, "mail")
    let staleMenu = TodayMenuModel.make(glance: decodedMail, hostStale: false, now: now)
    XCTAssertEqual(staleMenu.title, TodayMenuModel.staleMark)
    XCTAssertEqual(staleMenu.top.first, .text("Couldn't check Mail"))

    let yesterday = try glance(payload(kind: "stale", lastCheckedAt: "\"2026-12-06T23:10:00Z\""))
    XCTAssertEqual(
      TodayMenuModel.make(glance: yesterday, hostStale: false, now: now).top.first,
      .text("Last checked yesterday 6:10"))

    let future = try glance(payload(kind: "snoozed"))
    XCTAssertEqual(future.verdict.kind, .unknown)
    let shown = future.effectiveVerdict(now: now, hostStale: false)
    XCTAssertEqual(shown.kind, .stale)
    XCTAssertEqual(
      TodayGlanceText.verdictLine(shown, timeZone: future.timeZone, now: now), "Last checked 9:55")
    XCTAssertEqual(
      TodayMenuModel.make(glance: future, hostStale: false, now: now).title,
      TodayMenuModel.staleMark)
  }

  func testOutdatedOrHostStaleGlanceIsNeverClear() throws {
    let clear = try glance(payload(kind: "clear", count: 0))
    XCTAssertEqual(clear.effectiveVerdict(now: now, hostStale: false).kind, .clear)
    let late = clear.effectiveVerdict(now: now.addingTimeInterval(900), hostStale: false)
    XCTAssertEqual(
      late, TodayGlanceVerdict(kind: .stale, count: 0, lastCheckedAt: "2026-12-07T14:58:00Z"))
    XCTAssertEqual(clear.effectiveVerdict(now: now, hostStale: true).kind, .stale)
    let setup = try glance(payload(kind: "not_set_up", count: 0, lastCheckedAt: "null"))
    XCTAssertEqual(setup.effectiveVerdict(now: now, hostStale: true).kind, .notSetUp)
    let serverStale = try glance(payload(kind: "stale", lastCheckedAt: "\"2026-12-07T11:10:00Z\""))
    XCTAssertEqual(
      serverStale.effectiveVerdict(now: now.addingTimeInterval(3600), hostStale: true)
        .lastCheckedAt,
      "2026-12-07T11:10:00Z")
  }

  func testWidgetStorageHonorsWorkspacePrivacyButKeepsTheCount() throws {
    let g = try glance(payload())
    let defaults = g.filtered(workspaces: ["tasks", "reminders", "calendar"])
    XCTAssertEqual(defaults.needsYou.map(\.id), ["task:t1", "reminder:r1"])
    XCTAssertEqual(defaults.verdict.count, 2)
    XCTAssertNil(defaults.money)
    XCTAssertNil(defaults.nextEvent)
    var said = g
    said.day = TodayGlanceDay(sentence: "Dana needs the lease before lunch.")
    said.eventsLeft = 2
    said.more = [.init(workspace: "mail", count: 2), .init(workspace: "tasks", count: 1)]
    let kept = said.filtered(workspaces: ["tasks", "reminders", "calendar", "finances"])
    XCTAssertNil(kept.day)
    XCTAssertNil(kept.eventsLeft)
    XCTAssertEqual(kept.more?.map(\.workspace), ["tasks"])
    let tasksOnly = g.filtered(workspaces: ["tasks", "finances", "mail"])
    XCTAssertEqual(tasksOnly.needsYou.map(\.id), ["task:t1", "mail:m1"])
    XCTAssertNil(tasksOnly.nextEvent)
    XCTAssertEqual(tasksOnly.money?.text, "$420 left to spend this month")
    XCTAssertEqual(g.filtered(workspaces: []).checklist, [])
    // The snapshot filter used for App Group storage applies the same rules.
    var snapshot = NativeSnapshot(
      schemaVersion: 1, serverUrl: "https://api.example.com", accountId: "a",
      generatedAt: g.generatedAt, timeZone: g.timeZone, tasks: [], reminders: [], events: [],
      financeSummary: nil, stale: false)
    snapshot.todayGlance = LenientTodayGlance(g)
    XCTAssertEqual(snapshot.filtered(workspaces: ["calendar"], now: now).glance?.needsYou, [])
  }

  func testAmbientEventsComeOnlyFromTheRedactedCalendar() throws {
    var g = try glance(payload())
    g.nextEvent?.title = "Private visit"
    g.nextEvent?.location = "Clinic"
    var privateRow = g.needsYou[0]
    privateRow.kind = "event"
    privateRow.workspace = "calendar"
    privateRow.title = "Private visit"
    g.needsYou.append(privateRow)
    var snapshot = NativeSnapshot(
      schemaVersion: 1, serverUrl: "https://api.example.com", accountId: "a",
      generatedAt: g.generatedAt, timeZone: g.timeZone, tasks: [], reminders: [],
      events: [
        CalendarItem(
          id: "e1", title: "Private visit", startsAt: "2026-12-07T16:00:00Z",
          endsAt: "2026-12-07T16:30:00Z", allDay: false,
          conferenceUrl: "https://example.test/secret",
          calendarId: "c", status: "confirmed")
      ], financeSummary: nil, stale: false, todayGlance: LenientTodayGlance(g))
    XCTAssertNil(snapshot.briefing(at: now)?.nextEvent)
    let event = CalendarNow.Event(
      id: "e1|2026-12-07T16:00:00Z", title: "Busy", startsAt: "2026-12-07T16:00:00Z",
      endsAt: "2026-12-07T16:30:00Z", countsAsNext: true)
    snapshot.calendarToday = CalendarNow(
      generatedAt: g.generatedAt, timeZone: g.timeZone, date: "2026-12-07", next: event,
      happeningNow: [], later: [], freeBlocks: [], meals: [], overload: nil, nothingLeft: false)
    let widget = snapshot.widgetSnapshot(workspaces: ["tasks", "calendar"])
    XCTAssertEqual(widget.glance?.checklist, g.checklist)
    XCTAssertEqual(snapshot.events.first?.title, "Private visit")
    XCTAssertTrue(widget.events.isEmpty)
    let stored = String(decoding: try JSONEncoder().encode(widget), as: UTF8.self)
    let menu = TodayMenuModel.make(glance: snapshot.briefing(at: now), hostStale: false, now: now)
    let rendered = String(decoding: try JSONEncoder().encode(menu), as: UTF8.self)
    for secret in ["Private visit", "Clinic", "example.test/secret"] {
      XCTAssertFalse(stored.contains(secret))
      XCTAssertFalse(rendered.contains(secret))
    }
    XCTAssertEqual(widget.briefing(at: now)?.nextEvent?.title, "Busy")
    XCTAssertEqual(menu.nextEvent?.path, "/calendar?event=e1")
    XCTAssertNil(widget.briefing(at: now.addingTimeInterval(3600))?.nextEvent)
    XCTAssertNil(snapshot.widgetSnapshot(workspaces: ["tasks"]).briefing(at: now)?.nextEvent)
    snapshot.calendarToday?.next?.countsAsNext = false
    XCTAssertNil(snapshot.briefing(at: now)?.nextEvent)
    snapshot.calendarToday?.next = nil
    XCTAssertNil(snapshot.briefing(at: now)?.nextEvent)
  }

  func testOlderClearSnapshotExpiresAtItsOwnDeadlineWithoutAnotherFetch() throws {
    var g = try glance(payload(kind: "clear", count: 0, generatedAt: "2026-12-07T14:46:00Z"))
    g.nextEvent = nil
    let deadline = now.addingTimeInterval(60)
    let snapshot = NativeSnapshot(
      schemaVersion: 1, serverUrl: "https://api.example.com", accountId: "a",
      generatedAt: g.generatedAt, timeZone: g.timeZone, tasks: [], reminders: [], events: [],
      financeSummary: nil, stale: false, todayGlance: LenientTodayGlance(g))
    XCTAssertEqual(snapshot.widgetDates(from: now).prefix(2), [now, deadline])
    XCTAssertEqual(g.expiresAt, deadline)
    XCTAssertEqual(g.nextUpdate(after: now), deadline)
    XCTAssertEqual(
      g.effectiveVerdict(now: deadline.addingTimeInterval(-1), hostStale: false).kind, .clear)
    XCTAssertEqual(g.effectiveVerdict(now: deadline, hostStale: false).kind, .stale)
    let menu = TodayMenuModel.make(glance: g, hostStale: false, now: deadline)
    XCTAssertEqual(menu.title, "–")
    XCTAssertEqual(menu.top.first, .text("Last checked 9:46"))
    XCTAssertNil(g.nextUpdate(after: deadline))
    g.verdict.kind = .noAccess
    XCTAssertNil(g.nextUpdate(after: now))
    XCTAssertEqual(g.effectiveVerdict(now: deadline, hostStale: false).kind, .noAccess)
  }

  func testMenuTitleAndCountStates() throws {
    XCTAssertEqual(TodayMenuModel.make(glance: nil, hostStale: false, now: now), .signedOut)
    let needs = TodayMenuModel.make(glance: try glance(payload()), hostStale: false, now: now)
    XCTAssertEqual(needs.title, "2")
    XCTAssertEqual(needs.tooltip, "nohmi · 2 things need you")
    let one = TodayMenuModel.make(glance: try glance(payload(count: 1)), hostStale: false, now: now)
    XCTAssertEqual(one.items.first, .text("1 thing needs you"))
    let clear = TodayMenuModel.make(
      glance: try glance(payload(kind: "clear", count: 0)), hostStale: false, now: now)
    XCTAssertEqual(clear.title, "")
    XCTAssertEqual(clear.items.first, .text("You're clear"))
    let stale = TodayMenuModel.make(glance: try glance(payload()), hostStale: true, now: now)
    XCTAssertEqual(stale.title, TodayMenuModel.staleMark)
    XCTAssertEqual(stale.items.first, .text("Last checked 9:58"))
    let setup = TodayMenuModel.make(
      glance: try glance(payload(kind: "not_set_up", count: 0, lastCheckedAt: "null")),
      hostStale: false, now: now)
    XCTAssertEqual(setup.title, "")
    XCTAssertFalse(setup.items.contains { $0.text.hasSuffix("more in nohmi") })
    let many = TodayMenuModel.make(
      glance: try glance(payload(count: 140)), hostStale: false, now: now)
    XCTAssertEqual(many.title, "99+")
  }

  func testMenuDropsDownTheWholeBriefing() throws {
    let model = TodayMenuModel.make(
      glance: try glance(payload(count: 7, leaveBy: "\"2026-12-07T15:40:00Z\"")), hostStale: false,
      now: now)
    XCTAssertEqual(
      model.items,
      [
        .text("7 things need you"),
        .link("Pay rent · Overdue since Friday", "/tasks?task=t1"),
        .link("Call Dana", "/tasks?reminder=r1"),
        .link("Lease renewal · From Sam · waiting 2 days", "/mail?thread=m1"),
        .link("4 more in nohmi", "/today"),
        .separator,
        .link("Next: Standup · Leave by 10:40 AM", "/calendar?event=e1"),
        .link("$420 left to spend this month", "/finances"),
        .text("Handled for you: 4"),
        .separator,
        .text("Tasks · checked 9:55 AM"),
        .text("Mail · not connected"),
        .separator,
        .link("Open Today", "/today"),
      ])
    // A finished event drops out; failed sources say how to repair.
    let later = TodayMenuModel.make(
      glance: try glance(
        payload(
          sources: """
            [{"workspace":"finances","coverage":"failed","checkedAt":null},
             {"workspace":"calendar","coverage":"no_access","checkedAt":null}]
            """)),
      hostStale: false, now: parseDate("2026-12-07T17:00:00Z")!)
    XCTAssertFalse(later.items.contains { $0.text.hasPrefix("Next:") })
    XCTAssertTrue(later.items.contains(.text("Finances · check failed, open nohmi to repair")))
    XCTAssertFalse(later.items.contains { $0.text.hasPrefix("Calendar") })
    XCTAssertEqual(model.json["title"] as? String, "7")
    // Sections for a shared builder: Calendar's events go between top and bottom.
    XCTAssertEqual(model.top.count, 5)
    XCTAssertEqual(
      model.nextEvent, .link("Next: Standup · Leave by 10:40 AM", "/calendar?event=e1"))
    XCTAssertEqual(model.bottom.first, .link("$420 left to spend this month", "/finances"))
    XCTAssertEqual(model.bottom.last, .link("Open Today", "/today"))
    XCTAssertEqual((model.json["top"] as? [Any])?.count, 5)
    XCTAssertNotNil(model.json["nextEvent"])
  }

  func testAReusedGlanceReadsStaleWithoutStalingTheSnapshot() throws {
    func snapshot(_ flag: String) throws -> NativeSnapshot {
      try JSONDecoder().decode(
        NativeSnapshot.self,
        from: Data(
          """
          {"schemaVersion":1,"serverUrl":"https://api.example.com","accountId":"a",
           "generatedAt":"2026-12-07T14:58:00Z","timeZone":"America/New_York","tasks":[],
           "reminders":[],"events":[],"financeSummary":null,"stale":false\(flag),
           "todayGlance":\(String(decoding: payload(), as: UTF8.self))}
          """.utf8))
    }
    let fresh = try snapshot("")
    XCTAssertFalse(fresh.glanceStale)
    XCTAssertEqual(
      fresh.glance?.effectiveVerdict(now: now, hostStale: fresh.glanceStale).kind, .needsYou)
    let reused = try snapshot(",\"todayGlanceStale\":true")
    XCTAssertFalse(reused.stale)
    XCTAssertTrue(reused.glanceStale)
    let menu = TodayMenuModel.make(glance: reused.glance, hostStale: reused.glanceStale, now: now)
    XCTAssertEqual(menu.title, TodayMenuModel.staleMark)
    XCTAssertEqual(menu.top.first, .text("Last checked 9:58"))
    // The flag survives the App Group round trip and the workspace filter.
    let stored = try JSONDecoder().decode(
      NativeSnapshot.self,
      from: JSONEncoder().encode(reused.filtered(workspaces: ["tasks"], now: now)))
    XCTAssertTrue(stored.glanceStale)
    XCTAssertFalse(try snapshot(",\"todayGlanceStale\":false").glanceStale)
  }

  func testMenuHidesFinancesUnlessOptedIn() throws {
    var g = try glance(payload())
    g.needsYou.append(
      TodayGlanceItem(
        id: "finance:f1", workspace: "finances", kind: "finance_review", recordId: "f1",
        title: "Review a charge", context: nil, urgency: "due_today", at: nil, path: "/reviews",
        action: "open", reason: nil))
    let hidden = g.hidingFinances()
    XCTAssertNil(hidden.money)
    XCTAssertFalse(hidden.needsYou.contains { $0.workspace == "finances" })
    XCTAssertEqual(hidden.verdict, g.verdict)
    let menu = TodayMenuModel.make(glance: hidden, hostStale: false, now: now)
    XCTAssertFalse(menu.items.contains { $0.path == "/finances" || $0.path == "/reviews" })
    XCTAssertTrue(
      TodayMenuModel.make(glance: g, hostStale: false, now: now).bottom.contains {
        $0.path == "/finances"
      })
  }

  func testCoverageHintNamesWhatIsBehind() throws {
    let g = try glance(
      payload(
        kind: "stale",
        sources: """
          [{"workspace":"mail","coverage":"stale","checkedAt":"2026-12-07T11:10:00Z"},
           {"workspace":"calendar","coverage":"stale","checkedAt":null}]
          """))
    let verdict = g.effectiveVerdict(now: now, hostStale: false)
    XCTAssertEqual(
      TodayGlanceText.coverageHint(g, effective: verdict), "Mail, Calendar not checked recently")
    let failed = try glance(
      payload(sources: "[{\"workspace\":\"mail\",\"coverage\":\"failed\",\"checkedAt\":null}]"))
    XCTAssertEqual(
      TodayGlanceText.coverageHint(failed, effective: failed.verdict), "Mail needs attention")
    let fine = try glance(payload())
    XCTAssertNil(TodayGlanceText.coverageHint(fine, effective: fine.verdict))
    XCTAssertEqual(
      TodayGlanceText.coverageHint(
        fine, effective: fine.effectiveVerdict(now: now, hostStale: true)),
      "May be outdated · Open nohmi")
    XCTAssertEqual(TodayGlanceText.clipped("abcdef", to: 4), "abc…")
  }
}
