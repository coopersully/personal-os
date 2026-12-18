import AppIntents
import SwiftUI

// Calendar's two Siri phrases, registered in NohmiShortcuts (NohmiShortcuts.swift): an app has one
// App Shortcuts provider. Both read the same redacted today answer as the widgets, work with no
// agent, and change nothing. Calendar may use at most these two phrases.

struct WhatsNextIntent: AppIntent {
  static var title: LocalizedStringResource = "What's next?"
  static var description = IntentDescription("Hear your next event today and how soon it starts.")
  static var openAppWhenRun = false

  func perform() async throws -> some IntentResult & ProvidesDialog & ShowsSnippetView {
    do {
      let result = try await CalendarTodayLoader.load()
      let now = Date()
      let answer = CalendarSpoken.whatsNext(result.forDisplay, now: now)
      return .result(
        dialog: "\(result.stale ? "From the last check: " + answer : answer)",
        view: AnyView(CalendarSnippet(today: result.forDisplay, now: now, showFree: false)))
    } catch {
      return .result(dialog: "\(CalendarSpoken.failure(error))", view: AnyView(EmptyView()))
    }
  }
}

struct WhenAmIFreeIntent: AppIntent {
  static var title: LocalizedStringResource = "When am I free today?"
  static var description = IntentDescription("Hear the free time left on your calendar today.")
  static var openAppWhenRun = false

  func perform() async throws -> some IntentResult & ProvidesDialog & ShowsSnippetView {
    do {
      let result = try await CalendarTodayLoader.load()
      let now = Date()
      let answer = CalendarSpoken.whenFree(result.forDisplay, now: now)
      return .result(
        dialog: "\(result.stale ? "From the last check: " + answer : answer)",
        view: AnyView(CalendarSnippet(today: result.forDisplay, now: now, showFree: true)))
    } catch {
      return .result(dialog: "\(CalendarSpoken.failure(error))", view: AnyView(EmptyView()))
    }
  }
}

/// The snippet under Siri's answer: the next event, then free time or the rest of today.
struct CalendarSnippet: View {
  let today: CalendarNow
  let now: Date
  let showFree: Bool
  private func time(_ date: Date?) -> String {
    date?.formatted(date: .omitted, time: .shortened) ?? ""
  }
  var body: some View {
    let m = today.at(now)
    VStack(alignment: .leading, spacing: 6) {
      if let next = m.next {
        HStack {
          Text(next.title).font(.headline).lineLimit(1)
          Spacer()
          Text(time(next.start)).font(.subheadline.monospacedDigit()).foregroundStyle(.secondary)
        }
      } else if !showFree && m.now.isEmpty {
        Text(today.noNextLabel).foregroundStyle(.secondary)
      }
      if showFree {
        Text(CalendarSpoken.whenFree(today, now: now)).foregroundStyle(.secondary)
      } else {
        ForEach(Array(m.rows.prefix(4))) { row in
          switch row {
          case .event(let e):
            HStack {
              Text(e.title).font(.subheadline).lineLimit(1)
              Spacer()
              Text(time(e.start)).font(.subheadline.monospacedDigit()).foregroundStyle(.secondary)
            }
          case .free(let until, let minutes):
            Text("\(calendarDurationText(minutes: minutes)) free until \(time(until))")
              .font(.subheadline).foregroundStyle(.secondary)
          }
        }
      }
    }
    .padding()
  }
}
