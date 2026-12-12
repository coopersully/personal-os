import XCTest

@testable import PersonalOsNative

final class MailGlanceTests: XCTestCase {
  let now = parseDate("2026-12-07T15:40:00Z")!
  let utc = TimeZone(identifier: "UTC")!
  /// Locale time formats may use a narrow no-break space before AM/PM.
  func plain(_ text: String) -> String { text.replacingOccurrences(of: "\u{202F}", with: " ") }

  func glance(
    needsReply: [MailGlanceNeedsReply] = [], waitingOn: [MailGlanceWaitingOn] = [],
    counts: MailGlanceCounts? = nil, checkedAt: String? = "2026-12-07T09:40:00Z"
  ) -> MailGlance {
    MailGlance(
      version: 1, accounts: [], needsReply: needsReply, waitingOn: waitingOn, nextNewSender: nil,
      counts: counts
        ?? MailGlanceCounts(
          needReply: needsReply.count, waiting: waitingOn.count, newSenders: 0, handledToday: 0),
      checkedAt: checkedAt, generatedAt: "2026-12-07T15:40:00Z")
  }
  func row(_ name: String?, _ subject: String, _ since: String, draft: Bool = false)
    -> MailGlanceNeedsReply
  {
    MailGlanceNeedsReply(
      threadId: UUID().uuidString, accountId: "a",
      from: MailGlancePerson(name: name, address: "\(subject.prefix(3).lowercased())@x.test"),
      subject: subject, waitingSince: since, reason: nil, draftReady: draft)
  }

  func testGetMailThatNeedsMeRefusesAnOlderCopy() {
    // Even an empty older copy is refused: an automation must not read it as nothing needing you.
    for old in [glance(), glance(needsReply: [row("Jo", "Lease", "2026-12-07T09:00:00Z")])] {
      XCTAssertThrowsError(try MailNeedsMeList.answer(old, stale: true)) { error in
        XCTAssertEqual(error as? MailNeedsMeList.Refusal, .stale)
      }
    }
    XCTAssertEqual(
      MailNeedsMeList.Refusal.stale.message,
      "Couldn't get Mail's latest state, so I didn't return an older list. Try again when you're online."
    )
    XCTAssertThrowsError(try MailNeedsMeList.answer(glance(checkedAt: nil), stale: false)) {
      XCTAssertEqual($0 as? MailNeedsMeList.Refusal, .notChecked)
    }
  }

  func testGetMailThatNeedsMeListsAFreshGlanceAndTheFullCount() throws {
    let rows = (1...6).map { row("P\($0)", "S\($0)", "2026-12-07T0\($0):00:00Z") }
    let counts = MailGlanceCounts(needReply: 9, waiting: 0, newSenders: 0, handledToday: 0)
    let many = try MailNeedsMeList.answer(glance(needsReply: rows, counts: counts), stale: false)
    XCTAssertEqual(many.listed, rows)
    XCTAssertEqual(many.total, 9)
    XCTAssertTrue(many.hasMore, "A shortcut can tell some conversations weren't listed")
    XCTAssertEqual(many.generatedAt, "2026-12-07T15:40:00Z")
    XCTAssertEqual(
      MailNeedsMeList.dialog(many), "9 conversations need your reply. Here are the 6 waiting longest.")

    let all = try MailNeedsMeList.answer(glance(needsReply: rows), stale: false)
    XCTAssertEqual(all.total, 6)
    XCTAssertFalse(all.hasMore)
    XCTAssertEqual(MailNeedsMeList.dialog(all), "6 conversations need your reply.")
    let one = try MailNeedsMeList.answer(glance(needsReply: [rows[0]]), stale: false)
    XCTAssertFalse(one.hasMore)
    XCTAssertEqual(MailNeedsMeList.dialog(one), "1 conversation needs your reply.")
    let none = try MailNeedsMeList.answer(glance(), stale: false)
    XCTAssertEqual(
      none, MailNeedsMeList.Answer(listed: [], total: 0, generatedAt: "2026-12-07T15:40:00Z"))
    XCTAssertFalse(none.hasMore)
    XCTAssertEqual(MailNeedsMeList.dialog(none), "Nothing needs your reply.")
  }

  func testDecodesTheApiEnvelopeAndRefusesOtherVersions() throws {
    let body = """
      {"glance":{"version":1,"accounts":[{"id":"a","label":"Home","email":null}],
      "needsReply":[{"threadId":"t","accountId":"a","from":{"name":null,"address":"jo@x.test"},
      "subject":"Hi","waitingSince":"2026-12-07T09:00:00.000Z","reason":null,"draftReady":true}],
      "waitingOn":[],"nextNewSender":null,
      "counts":{"needReply":1,"waiting":0,"newSenders":0,"handledToday":4},
      "checkedAt":null,"generatedAt":"2026-12-07T09:40:00.000Z","futureField":true}}
      """
    let decoded = try MailGlance.decode(Data(body.utf8))
    XCTAssertEqual(decoded.needsReply.first?.from.display, "jo@x.test")
    XCTAssertEqual(decoded.accounts.first?.label, "Home")
    XCTAssertTrue(decoded.needsReply.first?.draftReady == true)
    // A glance from before Reply-To was sent still decodes, with no Reply-To.
    XCTAssertNil(decoded.needsReply.first?.replyTo)
    let withReplyTo = try MailGlance.decode(
      Data(
        body.replacingOccurrences(
          of: #""subject":"Hi""#,
          with: #""replyTo":{"name":"Team","address":"team@x.test"},"subject":"Hi""#
        ).utf8))
    XCTAssertEqual(withReplyTo.needsReply.first?.replyTo?.address, "team@x.test")
    let bare = try JSONEncoder().encode(decoded)
    XCTAssertEqual(try MailGlance.decode(bare), decoded)
    var future = decoded
    future.version = 2
    XCTAssertThrowsError(try MailGlance.decode(JSONEncoder().encode(future)))
  }

  private struct Oversize: Error {}
  private struct Offline: Error {}
  private actor Calls {
    var created = 0
    func create() -> Int {
      created += 1
      return created
    }
  }

  private typealias Draft = MailReplyDraftPlan.Draft
  private let thread = "thread-1"
  private func plan(
    _ drafts: @escaping () async throws -> [Draft], create: @escaping () async throws -> String
  ) async throws -> MailReplyDraftPlan.Outcome {
    try await MailReplyDraftPlan.draft(on: thread, drafts: drafts, create: create)
  }

  func testSiriDraftReusesAnUnsentDraftWithoutSavingAnother() async throws {
    let calls = Calls()
    let outcome = try await plan(
      {
        [
          Draft(id: "sent", threadId: self.thread, sentAt: "2026-12-09T10:00:00Z", sendStatus: "sent"),
          Draft(id: "elsewhere", threadId: "thread-2"),
          Draft(id: "draft-1", threadId: self.thread),
        ]
      }, create: { "new-\(await calls.create())" })
    XCTAssertEqual(outcome, .existing("draft-1"))
    XCTAssertEqual(outcome.draftId, "draft-1")
    XCTAssertNil(outcome.spoken)
    let created = await calls.created
    XCTAssertEqual(created, 0)
  }

  func testSiriDraftIsSavedOnlyWhenTheLookupFoundNone() async throws {
    let calls = Calls()
    let outcome = try await plan({ [] }, create: { "new-\(await calls.create())" })
    XCTAssertEqual(outcome, .created("new-1"))
    XCTAssertEqual(outcome.draftId, "new-1")
  }

  func testSiriLeavesADecisionOwnedReplyToItsDecision() async throws {
    let calls = Calls()
    let outcome = try await plan(
      { [Draft(id: "owned", threadId: self.thread, managedDecision: true)] },
      create: { "new-\(await calls.create())" })
    XCTAssertEqual(outcome, .decisionOwned)
    XCTAssertNil(outcome.draftId, "The conversation opens alone")
    XCTAssertEqual(
      outcome.spoken,
      "A reply to this is waiting in a Mail decision, so I opened the conversation and didn't save a draft."
    )
    let created = await calls.created
    XCTAssertEqual(created, 0, "No draft is saved beside the decision's reply")
  }

  func testSiriReusesAnOrdinaryDraftBesideADecisionOwnedOne() async throws {
    let calls = Calls()
    let outcome = try await plan(
      {
        [
          Draft(id: "owned", threadId: self.thread, managedDecision: true),
          Draft(id: "mine", threadId: self.thread, managedDecision: false),
        ]
      }, create: { "new-\(await calls.create())" })
    XCTAssertEqual(outcome, .existing("mine"))
    let created = await calls.created
    XCTAssertEqual(created, 0)
  }

  func testSiriDraftDecodesTheDecisionFlagOnlyWhenPresent() throws {
    let drafts = try JSONDecoder().decode(
      [Draft].self,
      from: Data(
        #"""
        [{"id":"a","threadId":"t","sentAt":null,"sendStatus":"draft","managedDecision":true,"body":"x"},
         {"id":"b","threadId":"t","sentAt":null,"sendStatus":"draft"}]
        """#.utf8))
    XCTAssertEqual(drafts.map(\.ownedByDecision), [true, false])
  }

  func testSiriSavesNothingWhenItCannotCheckForADraft() async throws {
    // Too large for the transport, offline or malformed: a draft may exist, so none is saved.
    for failure: Error in [Oversize(), Offline()] {
      let calls = Calls()
      let outcome = try await plan({ throw failure }, create: { "new-\(await calls.create())" })
      XCTAssertEqual(outcome, .lookupFailed)
      XCTAssertNil(outcome.draftId, "The conversation opens alone")
      XCTAssertEqual(
        outcome.spoken,
        "I opened the conversation, but couldn't check for an existing draft, so I didn't save a new one."
      )
      let created = await calls.created
      XCTAssertEqual(created, 0, "No draft is saved when the lookup failed")
    }
  }

  func testSiriOpensTheConversationAloneWhenTheDraftCannotBeSaved() async throws {
    let outcome = try await plan({ [] }, create: { throw Offline() })
    XCTAssertEqual(outcome, .saveFailed)
    XCTAssertNil(outcome.draftId)
    XCTAssertEqual(outcome.spoken, "I opened the conversation, but couldn't save a draft.")
  }

  func testSiriDraftStopsWhenTheSessionRefuses() async {
    for failure in [MailGlanceLoadFailure.signedOut, .locked, .unavailable("Set up")] {
      let calls = Calls()
      do {
        _ = try await plan({ throw failure }, create: { "new-\(await calls.create())" })
        XCTFail("A refused session must end the request")
      } catch {
        XCTAssertTrue(MailReplyDraftPlan.stops(error))
      }
      let created = await calls.created
      XCTAssertEqual(created, 0, "Nothing is saved for a refused session")
      // Signed out while saving, after a lookup that found no draft.
      do {
        _ = try await plan({ [] }, create: { throw failure })
        XCTFail("A refused session must end the request")
      } catch {
        XCTAssertTrue(MailReplyDraftPlan.stops(error))
      }
    }
  }

  func testWidgetDurationsAreCompactAndSpokenOnesAreWords() {
    XCTAssertEqual(MailGlanceText.waited("2026-12-07T15:39:50Z", now: now), "now")
    XCTAssertEqual(MailGlanceText.waited("2026-12-07T15:28:00Z", now: now), "12m")
    XCTAssertEqual(MailGlanceText.waited("2026-12-07T12:00:00Z", now: now), "3h")
    XCTAssertEqual(MailGlanceText.waited("2026-12-05T12:00:00Z", now: now), "2d")
    XCTAssertEqual(MailGlanceText.waited("2026-11-10T12:00:00Z", now: now), "3w")
    XCTAssertEqual(MailGlanceText.waited("not a date", now: now), "")
    XCTAssertEqual(MailGlanceText.spokenDuration("2026-12-07T15:30:00Z", now: now), "a few minutes")
    XCTAssertEqual(MailGlanceText.spokenDuration("2026-12-07T14:30:00Z", now: now), "1 hour")
    XCTAssertEqual(MailGlanceText.spokenDuration("2026-12-06T12:00:00Z", now: now), "1 day")
    XCTAssertEqual(MailGlanceText.spokenDuration("2026-11-20T12:00:00Z", now: now), "2 weeks")
  }

  func testFooterLeavesOutZeroPartsAndNeverCountsWhatNeedsYou() {
    let busy = glance(
      counts: MailGlanceCounts(needReply: 7, waiting: 2, newSenders: 1, handledToday: 45))
    XCTAssertEqual(
      plain(MailGlanceText.footer(busy, timeZone: utc)),
      "2 waiting · 45 handled today · Checked 9:40 AM")
    XCTAssertFalse(MailGlanceText.footer(busy, timeZone: utc).contains("7"))
    XCTAssertEqual(MailGlanceText.footer(glance(checkedAt: nil), timeZone: utc), "")
  }

  func testSpokenNeedsYouNamesPeopleLongestFirstAndNeverClaimsAllClearWithoutASync() {
    XCTAssertEqual(
      plain(MailGlanceText.needsYouSpoken(glance(), now: now, timeZone: utc)),
      "Nothing needs you. Mail last checked at 9:40 AM.")
    XCTAssertTrue(
      MailGlanceText.needsYouSpoken(glance(checkedAt: nil), now: now).hasPrefix(
        "Mail hasn't finished checking"))
    let rows = [
      row("Grant", "Saturday plans", "2026-12-05T12:00:00Z"),
      row(" ", "Lease", "2026-12-07T12:00:00Z", draft: true),
      row("Kim", "Budget", "2026-12-07T15:00:00Z"),
      row("Pat", "Deck", "2026-12-07T15:30:00Z"),
    ]
    let spoken = MailGlanceText.needsYouSpoken(
      glance(
        needsReply: rows,
        counts: MailGlanceCounts(needReply: 5, waiting: 0, newSenders: 0, handledToday: 0)),
      now: now)
    XCTAssertEqual(
      spoken,
      "Grant about Saturday plans, waiting 2 days. lea@x.test about Lease, waiting 3 hours, and a draft is ready. Kim about Budget, waiting a few minutes. And 2 more."
    )
  }

  func testSpokenWaitingOn() {
    XCTAssertEqual(MailGlanceText.waitingOnSpoken(glance(), now: now), "You're not waiting on anyone.")
    let pat = MailGlanceWaitingOn(
      threadId: "t", accountId: "a", person: MailGlancePerson(name: "Pat", address: "p@x.test"),
      subject: "Quote", since: "2026-12-03T12:00:00Z")
    XCTAssertEqual(
      MailGlanceText.waitingOnSpoken(glance(waitingOn: [pat]), now: now),
      "You're waiting on Pat about Quote, 4 days.")
    XCTAssertTrue(
      MailGlanceText.waitingOnSpoken(glance(checkedAt: nil), now: now).hasPrefix(
        "Mail hasn't finished"))
  }

  func testThreadRouteStaysUnderMail() {
    XCTAssertEqual(
      mailThreadPath("6f1c1a52-3f0f-4c63-9a4a-0b8f6d5d1e11"),
      "/mail?thread=6f1c1a52-3f0f-4c63-9a4a-0b8f6d5d1e11")
  }

  func testCacheIsScopedToOneIdentityAndAccountFilter() throws {
    let directory = FileManager.default.temporaryDirectory.appendingPathComponent(UUID().uuidString)
    try FileManager.default.createDirectory(at: directory, withIntermediateDirectories: true)
    defer { try? FileManager.default.removeItem(at: directory) }
    let cache = MailGlanceCache(container: directory)
    let home = glance(needsReply: [row("Grant", "Saturday", "2026-12-05T12:00:00Z")])
    try cache.write(home, identity: "https://n.test|me", accountIds: ["b", "a"])
    XCTAssertEqual(cache.read(identity: "https://n.test|me", accountIds: ["a", "b"]), home)
    XCTAssertNil(cache.read(identity: "https://n.test|me", accountIds: []))
    XCTAssertNil(cache.read(identity: "https://n.test|someone-else", accountIds: ["a", "b"]))
    // A new identity's write drops the previous identity's glances.
    try cache.write(glance(), identity: "https://n.test|someone-else", accountIds: [])
    XCTAssertNil(cache.read(identity: "https://n.test|me", accountIds: ["a", "b"]))
    cache.clear()
    XCTAssertNil(cache.read(identity: "https://n.test|someone-else", accountIds: []))
  }

  func testLockScreenNeverVouchesForAStaleEmptyGlance() {
    XCTAssertEqual(MailGlanceText.lockScreenEmpty(glance(), stale: false), "Nothing needs you")
    XCTAssertEqual(
      plain(MailGlanceText.lockScreenEmpty(glance(), stale: true, timeZone: utc)),
      "Nothing as of 9:40 AM")
    XCTAssertEqual(
      MailGlanceText.lockScreenEmpty(glance(checkedAt: nil), stale: true), "Mail is checking")
  }

  func testWidgetIdentityMatchesOnlyTheMarkedSession() {
    // sha256("session"), as expo-crypto writes it.
    let marker =
      "https://n.test|3f3af1ecebbd1410ab417ec0d27bbfcb5d340e177ae159b59fc8626c2dfd9175"
    XCTAssertEqual(MailWidgetIdentity.marker(origin: "https://n.test", token: "session"), marker)
    XCTAssertTrue(MailWidgetIdentity.matches(marker, origin: "https://n.test", token: "session"))
    // Marker A with token B: a switch is midway, so nothing is read under A.
    XCTAssertFalse(MailWidgetIdentity.matches(marker, origin: "https://n.test", token: "other"))
    XCTAssertFalse(MailWidgetIdentity.matches(marker, origin: "https://m.test", token: "session"))
    XCTAssertFalse(MailWidgetIdentity.matches(nil, origin: "https://n.test", token: "session"))
    XCTAssertTrue(
      MailWidgetIdentity.matches(
        "HTTPS://N.test/|" + MailWidgetIdentity.digest("session"), origin: "https://n.test",
        token: "session", normalize: { $0.lowercased().trimmingCharacters(in: ["/"]) }))
  }

  func testCachedGlanceStandsInOnlyForThePersonStillSignedIn() {
    XCTAssertEqual(MailWidgetIdentity.fallback(1, readFor: "a", now: "a"), 1)
    XCTAssertNil(MailWidgetIdentity.fallback(1, readFor: "a", now: nil))
    XCTAssertNil(MailWidgetIdentity.fallback(1, readFor: "a", now: "b"))
  }

  /// Marker A at capture, B's session at read time, A again before the request ends: the reader
  /// binds credentials to the captured identity, so B's glance is never fetched or cached as A's.
  func testReaderNeverPublishesASwitchedSessionUnderTheCapturedIdentity() async throws {
    let directory = FileManager.default.temporaryDirectory
      .appendingPathComponent(UUID().uuidString)
    try FileManager.default.createDirectory(at: directory, withIntermediateDirectories: true)
    defer { try? FileManager.default.removeItem(at: directory) }
    let cache = MailGlanceCache(container: directory)
    let a = MailWidgetIdentity.marker(origin: "https://n.test", token: "token-a")
    let b = MailWidgetIdentity.marker(origin: "https://n.test", token: "token-b")
    var markers = [a, b, a, a]  // capture, (B signed in at read), after fetch, fallback check
    var fetched: [String] = []
    let reader = MailGlanceSessionReader<String>(
      identity: { markers.isEmpty ? a : markers.removeFirst() },
      // The Keychain holds B's token while the marker flips to B and back.
      access: { expected in
        MailWidgetIdentity.matches(expected, origin: "https://n.test", token: "token-b")
          ? .signedIn("token-b") : .unavailable
      },
      cache: cache,
      fetch: { token, _ in
        fetched.append(token)
        return self.glance()
      })
    do {
      let result = try await reader.load(accountIds: [])
      XCTFail("Expected no glance for A, got \(result)")
    } catch is MailGlanceLoadFailure {}
    XCTAssertEqual(fetched, [])
    XCTAssertNil(cache.read(identity: a, accountIds: []))
  }

  func testReaderCachesUnderTheIdentityItsCredentialsBelongTo() async throws {
    let directory = FileManager.default.temporaryDirectory
      .appendingPathComponent(UUID().uuidString)
    try FileManager.default.createDirectory(at: directory, withIntermediateDirectories: true)
    defer { try? FileManager.default.removeItem(at: directory) }
    let cache = MailGlanceCache(container: directory)
    let a = MailWidgetIdentity.marker(origin: "https://n.test", token: "token-a")
    let reader = MailGlanceSessionReader<String>(
      identity: { a },
      access: { expected in
        MailWidgetIdentity.matches(expected, origin: "https://n.test", token: "token-a")
          ? .signedIn("token-a") : .unavailable
      },
      cache: cache,
      fetch: { _, _ in self.glance() })
    let result = try await reader.load(accountIds: [])
    XCTAssertFalse(result.stale)
    XCTAssertNotNil(cache.read(identity: a, accountIds: []))
    // A failed refresh falls back to A's own glance only while A is signed in.
    let failing = MailGlanceSessionReader<String>(
      identity: reader.identity, access: reader.access, cache: cache,
      fetch: { _, _ in throw URLError(.notConnectedToInternet) })
    let fallback = try await failing.load(accountIds: [])
    XCTAssertTrue(fallback.stale)
  }

  /// Cached A is read, then B signs in before the Keychain is read: whether the Keychain answers
  /// locked or no longer A's, the widget shows signed out, never A's glance.
  func testCachedGlanceIsNotShownWhenAnotherPersonSignedInDuringAccess() async throws {
    let directory = FileManager.default.temporaryDirectory
      .appendingPathComponent(UUID().uuidString)
    try FileManager.default.createDirectory(at: directory, withIntermediateDirectories: true)
    defer { try? FileManager.default.removeItem(at: directory) }
    let cache = MailGlanceCache(container: directory)
    let a = MailWidgetIdentity.marker(origin: "https://n.test", token: "token-a")
    let b = MailWidgetIdentity.marker(origin: "https://n.test", token: "token-b")
    try cache.write(glance(), identity: a, accountIds: [])
    for answer: MailWidgetAccess<String> in [.locked, .unavailable] {
      var current = a
      let reader = MailGlanceSessionReader<String>(
        identity: { current },
        access: { _ in
          current = b
          return answer
        },
        cache: cache,
        fetch: { _, _ in XCTFail("No fetch without credentials"); return self.glance() })
      do {
        let result = try await reader.load(accountIds: [])
        XCTFail("Expected signed out for \(answer), got \(result)")
      } catch MailGlanceLoadFailure.signedOut {}
    }
    // While A is still the one signed in, a locked iPhone keeps showing A's last glance.
    let locked = MailGlanceSessionReader<String>(
      identity: { a }, access: { _ in .locked }, cache: cache,
      fetch: { _, _ in self.glance() })
    let result = try await locked.load(accountIds: [])
    XCTAssertTrue(result.stale)
  }

  /// The production widget reader, with only the App Group marker and Keychain item injected:
  /// marker A when the load starts, B's session (marker B) when the Keychain is read, marker A
  /// again before the request would finish. B's glance must never be fetched or cached as A's.
  func testWidgetReaderHoldsTheCapturedIdentityThroughASwitchAndBack() async throws {
    let directory = FileManager.default.temporaryDirectory
      .appendingPathComponent(UUID().uuidString)
    try FileManager.default.createDirectory(at: directory, withIntermediateDirectories: true)
    defer { try? FileManager.default.removeItem(at: directory) }
    let cache = MailGlanceCache(container: directory)
    let origin = "https://n.test"
    let a = MailWidgetIdentity.marker(origin: origin, token: "token-a")
    let b = MailWidgetIdentity.marker(origin: origin, token: "token-b")
    var marker = a
    var markerReads: [String] = []
    var fetched: [String] = []
    let reader = MailGlanceSessionReader.widgets(
      identity: {
        markerReads.append(marker == a ? "A" : "B")
        // B's marker is seen once, then A is back for every later read.
        defer { marker = a }
        return marker
      },
      keychain: {
        // B signs in: the Keychain holds B's session and the marker says B.
        marker = b
        return .found(
          try! JSONSerialization.data(withJSONObject: ["origin": origin, "token": "token-b"]))
      },
      normalize: { $0 },
      cache: cache,
      fetch: { credentials, _ in
        fetched.append(credentials.token)
        return self.glance()
      })
    do {
      let result = try await reader.load(accountIds: [])
      XCTFail("Expected no glance for A, got \(result)")
    } catch is MailGlanceLoadFailure {}
    XCTAssertEqual(fetched, [])
    XCTAssertNil(cache.read(identity: a, accountIds: []))
    XCTAssertEqual(markerReads.first, "A")

    // The same reader accepts A's own session.
    let own = MailGlanceSessionReader.widgets(
      identity: { a },
      keychain: {
        .found(
          try! JSONSerialization.data(withJSONObject: ["origin": origin, "token": "token-a"]))
      },
      normalize: { $0 }, cache: cache, fetch: { _, _ in self.glance() })
    let result = try await own.load(accountIds: [])
    XCTAssertFalse(result.stale)
    XCTAssertNotNil(cache.read(identity: a, accountIds: []))
  }
}

