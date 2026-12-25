import Foundation

// The ritual Live Activity's data and rules, Foundation only. The iPhone widget target, the app and
// the app's RitualActivity module each build this file (symlinks), and ActivityKit matches their
// `RitualActivityAttributes` by name, so the copies must never diverge. The ActivityKit
// conformance lives in RitualActivityAttributes+ActivityKit.swift (iOS only).

/// One step still to do. The app decides the order (packages/domain/src/ritual-progress.ts).
struct RitualActivityStep: Codable, Hashable {
  /// What it takes to finish: a tick works from the Lock Screen, everything else opens the app.
  enum Kind: String, Codable { case check, answer, decide, show }
  var id: String
  var name: String
  var kind: Kind
}

/// One due ritual. Static for the activity's life: a different ritual is a new activity.
struct RitualActivityAttributes: Codable, Hashable {
  /// What changes while the activity runs.
  struct ContentState: Codable, Hashable {
    /// Steps in the ritual, as the ritual card counts them.
    var total: Int
    var done: Int
    /// The next unfinished steps, the current one first. Empty when the person hides step names,
    /// and shorter than what is left in a long ritual.
    var next: [RitualActivityStep] = []
    /// What the day still needs, shown once the ritual is done. A count, never a title.
    var after: String? = nil
    /// When the ritual stops being due; the activity is stale after it.
    var endsAt: Date? = nil
    /// The last tick did not save, and its step is back.
    var unsaved: Bool = false
  }
  var ritualId: String
  /// The ritual's own title: "Morning", "Evening" or the person's own.
  var title: String
  /// `morning` or `evening`: the sky, and sun or moon.
  var phase: String
}

extension RitualActivityAttributes.ContentState {
  var left: Int { max(0, total - done) }
  var finished: Bool { left == 0 }

  /// The state once `stepId` is ticked, or nil when it is not the current step (a second tap).
  func ticking(_ stepId: String) -> Self? {
    guard let step = next.first, step.id == stepId, step.kind == .check, !finished else { return nil }
    var state = self
    state.next.removeFirst()
    state.done += 1
    state.unsaved = false
    return state
  }

  /// Puts a step back at the front after its tick could not be saved. While names are hidden only
  /// the count goes back.
  func restoring(_ step: RitualActivityStep, named: Bool = true) -> Self {
    var state = self
    if !named {
      state.next = []
      state.done = max(0, state.done - 1)
    } else if !state.next.contains(where: { $0.id == step.id }) {
      state.next.insert(step, at: 0)
      state.done = max(0, state.done - 1)
    }
    state.unsaved = true
    return state
  }

  /// The person hid step names: the count and any save message stay.
  var hidingNames: Self {
    var state = self
    state.next = []
    return state
  }

  /// The person shows step names again. Names from before a tick that already moved the activity on
  /// are left out: the next refresh of Today brings the right ones.
  func naming(_ steps: [RitualActivityStep], done: Int) -> Self {
    guard next.isEmpty, done == self.done, !finished else { return self }
    var state = self
    state.next = steps
    return state
  }

  var completed: Self {
    var state = self
    state.done = total
    state.next = []
    state.unsaved = false
    return state
  }
}

/// Every line the Live Activity shows. No streaks, missed days or urgency words.
enum RitualActivityText {
  static let phases: Set<String> = ["morning", "evening"]
  typealias State = RitualActivityAttributes.ContentState

  /// "Morning · 1 of 5", then just the name once it is over.
  static func label(title: String, state: State) -> String {
    let name = title.trimmingCharacters(in: .whitespacesAndNewlines)
    return state.finished ? name : "\(name) · \(count(state))"
  }
  static func count(_ state: State) -> String { "\(state.done) of \(state.total)" }

  /// The current step, "4 steps left" when names are hidden, or "Morning done".
  static func headline(title: String, state: State) -> String {
    let name = title.trimmingCharacters(in: .whitespacesAndNewlines)
    if state.finished { return "\(name) done" }
    if let step = state.next.first { return step.name }
    return state.left == 1 ? "1 step left" : "\(state.left) steps left"
  }

  /// The line under the step, longest first: the view shows the first that fits, so a long list
  /// gives up names before it gives up its count. "Stretch, Read one page and 2 more".
  static func details(_ state: State, stale: Bool) -> [String] {
    if state.finished { return state.after.map { [$0] } ?? [] }
    if state.unsaved {
      let again = state.next.first?.kind == .check ? "Tap the check" : "Open nohmi"
      return ["Didn’t save. \(again) to try again."]
    }
    // After the ritual's window it stays quiet until the app ends it: no "missed" wording.
    if stale { return ["Whenever you’re ready."] }
    guard !state.next.isEmpty else { return ["Open nohmi to see them"] }
    let after = state.left - 1
    if after <= 0 { return ["Last one"] }
    let names = state.next.dropFirst().prefix(state.left <= 4 ? 3 : 2).map(\.name)
    let lists = (0..<names.count).map { (dropped: Int) -> String in
      let shown = names.dropLast(dropped)
      let more = after - shown.count
      return shown.joined(separator: ", ") + (more > 0 ? " and \(more) more" : "")
    }
    return lists + ["\(after) more after this"]
  }

  /// The word on the button when the step needs the app, or nil when a tick finishes it.
  static func action(_ state: State, stale: Bool) -> String? {
    guard !stale, let step = state.next.first else { return "Open" }
    switch step.kind {
    case .check: return nil
    case .answer: return "Answer"
    case .decide: return "Review"
    case .show: return "Read"
    }
  }
}

/// The low sun path the ritual card draws (apps/mobile/src/features/briefing/ritual-geometry.ts).
struct RitualActivityArc {
  var size: CGSize
  private var base: CGFloat { size.height - 10 }
  var start: CGPoint { CGPoint(x: 8, y: base) }
  var end: CGPoint { CGPoint(x: size.width - 8, y: base) }
  var control: CGPoint { CGPoint(x: size.width / 2, y: 10 - size.height * 0.55) }

  func points(_ count: Int) -> [CGPoint] {
    // Typed step by step: as one expression the compiler gives up on it.
    let steps = CGFloat(max(1, count - 1))
    return (0..<max(0, count)).map { (index: Int) -> CGPoint in
      let t: CGFloat = count == 1 ? 0.5 : 0.04 + 0.92 * CGFloat(index) / steps
      let q: CGFloat = 1 - t
      let from: CGFloat = q * q
      let bend: CGFloat = 2 * q * t
      let to: CGFloat = t * t
      let x: CGFloat = from * start.x + bend * control.x + to * end.x
      let y: CGFloat = from * start.y + bend * control.y + to * end.y
      return CGPoint(x: x, y: y)
    }
  }
}

/// Saves one tick through the same API the ritual card uses, always at the latest revision.
enum RitualActivitySave {
  enum Failure: Error { case notDue, unreadable }
  struct Remote: Decodable {
    struct Occurrence: Decodable {
      struct Response: Decodable {
        var stepId: String
        var submitted: Bool
        var ticked: Bool
        enum CodingKeys: String, CodingKey { case stepId, submitted, value }
        init(from decoder: Decoder) throws {
          let values = try decoder.container(keyedBy: CodingKeys.self)
          stepId = try values.decode(String.self, forKey: .stepId)
          submitted = try values.decode(Bool.self, forKey: .submitted)
          // Other answers are text; only a tick is a boolean.
          ticked = (try? values.decode(Bool.self, forKey: .value)) ?? false
        }
      }
      var id: String
      var status: String
      var revision: Int
      var responses: [Response]
    }
    var current: Occurrence?
  }

  /// Reads the ritual, then ticks the step unless it is already ticked. A failed write is read
  /// back once, so a revision another device moved, or a reply that got lost, still ends right.
  /// Returns true when the ritual is now complete.
  static func tick(
    ritualId: String, stepId: String, now: Date = Date(), requestId: () -> UUID = UUID.init,
    send: (_ method: String, _ path: String, _ body: [String: Any]?) async throws -> Data
  ) async throws -> Bool {
    var failure: Error = Failure.notDue
    for _ in 0..<2 {
      let ritual = try occurrence(try await send("GET", "/v1/rituals/current", nil), id: ritualId)
      if ritual.status == "completed" { return true }
      guard ritual.status == "pending" else { throw Failure.notDue }
      if ritual.responses.contains(where: { $0.stepId == stepId && $0.submitted && $0.ticked }) {
        return false
      }
      do {
        let data = try await send(
          "PUT", "/v1/rituals/occurrences/\(try segment(ritualId))/responses/\(try segment(stepId))",
          [
            "requestId": requestId().uuidString.lowercased(), "deviceId": "ios-live-activity",
            "expectedRevision": ritual.revision,
            "observedAt": ISO8601DateFormatter().string(from: now),
            "value": true, "submitted": true, "tracksReading": true,
          ])
        // Finishing can bring the next ritual forward, so a different one also means done.
        guard let saved = try JSONDecoder().decode(Remote.self, from: data).current,
          saved.id == ritualId
        else { return true }
        return saved.status == "completed"
      } catch { failure = error }
    }
    throw failure
  }

  private static func occurrence(_ data: Data, id: String) throws -> Remote.Occurrence {
    guard let remote = try? JSONDecoder().decode(Remote.self, from: data) else {
      throw Failure.unreadable
    }
    guard let current = remote.current, current.id == id else { throw Failure.notDue }
    return current
  }

  private static let unreserved = CharacterSet(
    charactersIn: "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_.~")

  /// Step IDs are free text without separators, so they are escaped rather than refused.
  private static func segment(_ id: String) throws -> String {
    guard !id.isEmpty, id != ".", id != "..",
      let escaped = id.addingPercentEncoding(withAllowedCharacters: unreserved)
    else { throw Failure.unreadable }
    return escaped
  }
}

/// Opens Today on the ritual that is due; the same link the Start check-in shortcut uses.
let ritualActivityURL = URL(string: "personal-os://today?ritual=due")!
