import SwiftUI
import WidgetKit

// The Lock Screen's three shapes for the widgets that came after the first set. Anyone can read a
// Lock Screen, so these say counts and days. Names, titles and amounts appear only where the person
// already allowed them there.

/// The one line above the clock, a rectangle and a circle that say the same thing.
private struct LockAnswer: View {
  let family: WidgetFamily
  let title: String
  var line: String? = nil
  var detail: String? = nil
  var note: String? = nil
  var wide: [ArtMark] = []
  var round: [ArtMark] = []
  var dim = false
  var isPrivate = false
  var body: some View {
    switch family {
    case .accessoryInline:
      // The line is short, so an old answer says so first, where it can't be cut off.
      Text(note == nil ? line ?? title : "Earlier: \(line ?? title)").privacySensitive(isPrivate)
    case .accessoryRectangular:
      WidgetLockRectangle(
        title: title, detail: detail, note: note, marks: wide, isPrivate: isPrivate)
    default:
      WidgetLockCircle(
        marks: round, label: [title, detail, note].compactMap { $0 }.joined(separator: ". "),
        dim: dim || note != nil, isPrivate: isPrivate)
    }
  }
}

private func lockMessage(_ failure: WidgetReadFailure) -> String {
  switch failure {
  case .signedOut, .needsSetup: return "Open nohmi to sign in"
  case .locked: return "Unlock to check"
  case .noAccess: return "Not on this account"
  case .notFound: return "That note is gone"
  case .turnedOff: return "Off for widgets"
  case .unavailable: return "Can\u{2019}t check right now"
  }
}
private let outdated = "May be outdated"

// MARK: Tasks

struct HabitsLock: View {
  let entry: HabitsEntry
  let family: WidgetFamily
  var body: some View {
    switch entry.current {
    case .failed(let failure):
      LockAnswer(
        family: family, title: "Habits", line: lockMessage(failure), detail: lockMessage(failure),
        round: WidgetArt.Lock.unknown, dim: true)
    case .ready(let week, let stale):
      let habits = HabitsStory(week: week, now: entry.date, stale: stale)
      if week.habits.isEmpty {
        LockAnswer(
          family: family, title: "No habits yet", note: stale ? outdated : nil,
          round: WidgetArt.Lock.open, dim: true)
      } else if week.today(entry.date) == nil {
        LockAnswer(
          family: family, title: "Open nohmi to refresh", round: WidgetArt.Lock.unknown, dim: true)
      } else {
        let left = habits.left.count
        LockAnswer(
          family: family, title: stale && left == 0 ? "Habits" : habits.count,
          note: stale ? outdated : nil, wide: WidgetArt.Lock.week(habits.stones),
          round: left == 0
            ? WidgetArt.Lock.check
            : WidgetArt.Lock.number("\(left)", left == 1 ? "habit" : "habits"))
      }
    }
  }
}

/// What is left today, on the line and the rectangle. The circle is TodayChecklistCircular.
struct TodayChecklistLock: View {
  let entry: TodayChecklistEntry
  let family: WidgetFamily
  var body: some View {
    switch entry.state {
    case .ready(let snapshot, let interactive):
      let rows = snapshot.rows(now: entry.date)
      let story = TasksStory(open: rows.count, finished: snapshot.finished(now: entry.date))
      let named = TodayWidgetSettings.showTitlesWhenLocked ? rows.first?.item.title : nil
      LockAnswer(
        family: family,
        title: story.open > 0
          ? "\(story.open) left today" : interactive ? "Clear for today" : "Clear when last checked",
        detail: named, note: interactive ? nil : outdated, wide: WidgetArt.Lock.row(story.stones),
        isPrivate: named != nil && family == .accessoryRectangular)
    case .count(let count):
      LockAnswer(family: family, title: "\(count) left today", note: "Last saved count")
    default:
      LockAnswer(
        family: family, title: "Tasks", line: checklistMessage(entry.state),
        detail: checklistMessage(entry.state))
    }
  }
}

// MARK: Notes

struct RecentNotesLock: View {
  let entry: RecentNotesEntry
  let family: WidgetFamily
  var body: some View {
    switch entry.current {
    case .failed(let failure):
      LockAnswer(
        family: family, title: "Notes", line: lockMessage(failure), detail: lockMessage(failure),
        round: WidgetArt.Lock.page(nil), dim: true)
    case .ready(let list, let stale):
      LockAnswer(
        family: family,
        title: NotesStory.week(list, now: entry.date)
          ?? (list.pages.isEmpty ? "No notes yet" : "Your notes"),
        detail: list.shown.first.flatMap { NotesStory.edited($0.updatedAt, now: entry.date) },
        note: stale ? outdated : nil, round: WidgetArt.Lock.page(nil))
    }
  }
}

/// How much of the note's list is done; never its words.
struct OneNoteLock: View {
  let entry: OneNoteEntry
  let family: WidgetFamily
  var body: some View {
    switch entry.current {
    case .failed(let failure):
      LockAnswer(
        family: family, title: "Note", line: lockMessage(failure), detail: lockMessage(failure),
        round: WidgetArt.Lock.page(nil), dim: true)
    case .ready(let page, let stale):
      let left = page.todos - page.done
      LockAnswer(
        family: family,
        title: page.todos == 0 ? "Your note" : left == 0 ? "Your list is done" : "\(left) left on your list",
        detail: page.todos == 0
          ? NotesStory.edited(page.updatedAt, now: entry.date) : NotesStory.progress(page),
        note: stale ? outdated : nil,
        wide: page.todos == 0
          ? [] : WidgetArt.Lock.row(WidgetArt.stones(done: page.done, open: left)),
        round: WidgetArt.Lock.page(left > 0 ? left : nil))
    }
  }
}

// MARK: Mail

/// Who the longest wait is for, by the same rule as "Needs you": names, and never on a covered screen.
struct MailWaitingOnLock: View {
  let entry: MailWaitingOnEntry
  let family: WidgetFamily
  @Environment(\.redactionReasons) private var redaction
  var body: some View {
    switch entry.state {
    case .signedOut: message("Open nohmi to sign in")
    case .message(let words): message(words)
    case .ready(let glance, let stale):
      if let first = glance.waitingOn.first {
        let hidden = redaction.contains(.privacy)
        let count = max(glance.counts.waiting, glance.waitingOn.count)
        let days = parseDate(first.since).map { max(0, MailStory.days(from: $0, to: entry.date)) }
        let long = days.map { $0 == 0 ? "Since today" : $0 == 1 ? "1 day" : "\($0) days" }
        LockAnswer(
          family: family,
          title: "Waiting on \(count) \(count == 1 ? "reply" : "replies")",
          line: hidden
            ? nil : [first.person.display, long?.lowercased()].compactMap { $0 }.joined(separator: ", "),
          detail: hidden ? nil : [first.person.display, long?.lowercased()].compactMap { $0 }
            .joined(separator: ", "),
          note: stale ? outdated : nil, wide: days.map { WidgetArt.Lock.flight(days: $0) } ?? [],
          round: days.map {
            $0 == 0
              ? WidgetArt.Lock.letter(nil)
              : WidgetArt.Lock.number("\($0)", $0 == 1 ? "day" : "days")
          } ?? WidgetArt.Lock.letter(nil), isPrivate: !hidden)
      } else {
        LockAnswer(
          family: family,
          title: glance.checkedAt == nil
            ? "Your mail is on its way" : stale ? "Mail may have changed" : "Everyone has replied",
          round: glance.checkedAt == nil || stale
            ? WidgetArt.Lock.letter(nil) : WidgetArt.Lock.check,
          dim: glance.checkedAt == nil || stale)
      }
    }
  }
  private func message(_ words: String) -> some View {
    LockAnswer(
      family: family, title: "Mail", line: words, detail: words,
      round: WidgetArt.Lock.letter(nil), dim: true)
  }
}

// MARK: Calendar

/// When the next event is: minutes while it is close, otherwise its time.
struct CalendarNextCircle: View {
  let entry: CalendarEntry
  var body: some View {
    if case .ready(let today, let stale) = entry.state {
      let moment = today.at(entry.date)
      if let start = moment.next?.start {
        let minutes = max(1, Int((start.timeIntervalSince(entry.date) / 60).rounded(.up)))
        let soon = minutes < 60
        LockAnswer(
          family: .accessoryCircular,
          title: soon
            ? "Next event in \(minutes) min"
            : "Next event at \(TodayHeadline.clock(start, timeZone: today.timeZone))",
          note: stale ? outdated : nil,
          round: soon
            ? WidgetArt.Lock.number("\(minutes)", "min")
            : WidgetArt.Lock.number(
              TodayHeadline.clock(start, timeZone: today.timeZone), "next"))
      } else {
        LockAnswer(
          family: .accessoryCircular, title: stale ? "Your day may have changed" : moment.noNextLabel,
          round: stale || !moment.hasCompleteAvailability
            ? WidgetArt.Lock.sun(now: 12, bars: []) : WidgetArt.Lock.check, dim: stale)
      }
    } else {
      LockAnswer(
        family: .accessoryCircular, title: calendarMessage(entry.state) ?? "Calendar",
        round: WidgetArt.Lock.sun(now: 12, bars: []), dim: true)
    }
  }
}

/// How much of the day is left. No event is named.
struct CalendarNowLock: View {
  let entry: CalendarEntry
  let family: WidgetFamily
  var body: some View {
    if case .ready(let today, let stale) = entry.state {
      let calendar = CalendarStory(
        today: today, moment: today.at(entry.date), now: entry.date, stale: stale)
      let said = calendar.day()
      let hour = TodayHeadline.hour(entry.date, timeZone: today.timeZone)
      let from = min(7, hour.rounded(.down))
      LockAnswer(
        family: family, title: said.title, detail: said.detail, note: said.note,
        wide: WidgetArt.Lock.day(from: from, to: 23, now: hour, bars: calendar.bars),
        round: WidgetArt.Lock.sun(now: hour, bars: calendar.bars))
    } else {
      let words = calendarMessage(entry.state) ?? ""
      LockAnswer(
        family: family, title: "Calendar", line: words, detail: words,
        round: WidgetArt.Lock.sun(now: 12, bars: []), dim: true)
    }
  }
}

// MARK: Finances

/// How much of the budgets is used, as a tank. An amount only where "Show amounts when locked" is on.
struct FinanceLeftToSpendLock: View {
  let entry: FinanceEntry
  let family: WidgetFamily
  var body: some View {
    if let (glance, outOfDate) = entry.glance {
      let budget = glance.categories.reduce(0) { $0 + $1.budgetCents }
      let spent = glance.categories.reduce(0) { $0 + $1.spentCents }
      if glance.state.showsAmounts, let left = glance.leftToSpend, budget > 0 {
        let share = Double(spent) / Double(budget)
        let percent = Int((min(1, max(0, share)) * 100).rounded())
        let hides = FinanceWidgetBackend.hidesAmountsWhenLocked
        let amount = FinanceMoney.leftOrOver(
          cents: left.amountCents, currencyCode: glance.currencyCode)
        LockAnswer(
          family: family, title: hides ? "Left to spend" : amount,
          line: hides ? "\(percent)% of budgets used" : amount,
          detail: hides
            ? "\(percent)% of budgets used"
            : FinanceGlanceText.untilPhrase(left, now: entry.date, timeZone: entry.timeZone),
          note: outOfDate ? entry.asOf(glance) : nil, wide: WidgetArt.Lock.tank(1 - share),
          round: WidgetArt.Lock.glass(1 - share))
      } else {
        LockAnswer(
          family: family, title: glance.state.headline,
          note: outOfDate && glance.state != .notSetUp ? entry.asOf(glance) : nil,
          round: WidgetArt.Lock.glass(0), dim: true)
      }
    } else {
      LockAnswer(
        family: family, title: "Left to spend", line: entry.messageTitle,
        detail: entry.messageTitle, round: WidgetArt.Lock.glass(0), dim: true)
    }
  }
}

// MARK: Decisions

/// How many decisions wait, and in which workspaces. The questions themselves are never here.
struct DecisionsLock: View {
  let entry: DecisionsEntry
  let family: WidgetFamily
  var body: some View {
    switch entry.current {
    case .failed(let failure):
      LockAnswer(
        family: family, title: "Decisions", line: lockMessage(failure),
        detail: lockMessage(failure), round: WidgetArt.Lock.unknown, dim: true)
    case .ready(let decisions, let stale):
      let story = DecisionsStory(decisions: decisions, stale: stale)
      let total = story.total
      LockAnswer(
        family: family, title: story.title,
        note: stale ? outdated : nil,
        wide: total == 0 ? [] : WidgetArt.Lock.workspaces(story.discs),
        round: total > 0
          ? WidgetArt.Lock.number("\(min(99, total))", total == 1 ? "decision" : "decisions")
          : story.isClear ? WidgetArt.Lock.check : WidgetArt.Lock.unknown,
        dim: total == 0 && !story.isClear)
    }
  }
}

// MARK: All of nohmi

struct WorkspacesLock: View {
  let glance: TodayGlance
  let stale: Bool
  let now: Date
  let family: WidgetFamily
  var body: some View {
    let lines = WorkspaceLine.lines(glance, now: now, stale: stale)
    let discs = WorkspaceLine.discs(lines)
    let waiting = lines.filter { ($0.count ?? 0) > 0 }
    // Nothing found while one of them couldn't be checked is not zero.
    let total = waiting.isEmpty && lines.contains { $0.count == nil }
      ? nil : waiting.reduce(0) { $0 + ($1.count ?? 0) }
    let title = WorkspacesStory.title(lines, glance, now: now, stale: stale)
    LockAnswer(
      family: family, title: title,
      line: waiting.isEmpty
        ? title : waiting.map { "\($0.name) \($0.count ?? 0)" }.joined(separator: ", "),
      wide: WidgetArt.Lock.workspaces(discs),
      round: WidgetArt.Lock.total(total, discs), dim: stale)
  }
}
