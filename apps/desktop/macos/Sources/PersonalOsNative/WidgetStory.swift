import Foundation

// What each widget says and draws, decided in one place from plain values: the sky, one sentence,
// one line of support and the shapes (WidgetArt.swift). Foundation only, so the Mac package tests
// it and the Mac and iPhone widgets tell the same story. docs/design/pictures.md is the contract.

/// A widget's background, top to bottom. The same skies as the pages (picture-palette.ts).
enum WidgetSky: Equatable {
  case okay, tight, fog, spending, ground, summit, mail, calendar, tasks, notes, dawn, day, night

  var colors: [UInt32] {
    switch self {
    case .okay: return [0x0c3626, 0x17603f, 0x2c8a5c]
    case .tight: return [0x4a2408, 0x8a4a10, 0xa8621a]
    case .fog: return [0x343c42, 0x4c575f, 0x66737a]
    case .spending: return [0x04382f, 0x07584a, 0x0c7a5f]
    case .ground: return [0x07252f, 0x0a3440, 0x0e4252]
    case .summit: return [0x5e2a08, 0x94500f, 0xb8742a]
    case .mail: return [0x470423, 0xa3064c, 0xc42d68]
    case .calendar: return [0x08214f, 0x0f3f8c, 0x2c67b8]
    case .tasks: return [0x1e0b4d, 0x4318a0, 0x6a35cf]
    case .notes: return [0xf6dca3, 0xfae7be, 0xfdf3dd]
    case .dawn: return [0xadabe6, 0xd5c2ce, 0xfedab5]
    case .day: return [0x9bc8e5, 0xafd4e8, 0xc3dff0]
    case .night: return [0x142141, 0x223158, 0x31416e]
    }
  }
  /// Dark words on a pale sky.
  var isPale: Bool { self == .dawn || self == .day || self == .notes }
}

struct WidgetStory {
  /// A small line above the title, only where the title is a bare amount.
  var caption: String? = nil
  var title: String
  var detail: String? = nil
  /// How old an out-of-date answer is, or what else is true.
  var note: String? = nil
  var sky: WidgetSky
  var bigTitle = false
  /// One where the drawing starts high.
  var detailLines = 2
  /// Redacted on a locked iPhone unless the person allowed it there.
  var titleIsPrivate = false
  var detailIsPrivate = false
  /// What the drawing's own labels say, for VoiceOver.
  var spoken: String? = nil
  /// `plain` is a widget without its sky: tinted by the person, or drawn in one color.
  var art: (_ canvas: ArtCanvas, _ plain: Bool) -> [ArtMark] = { _, _ in [] }

  static func message(_ title: String, _ detail: String?, sky: WidgetSky = .fog) -> WidgetStory {
    WidgetStory(title: title, detail: detail, sky: sky)
  }
  var label: String { Self.sentence([caption, title, detail, note, spoken]) }
  /// What VoiceOver may read while private words are covered.
  var redactedLabel: String {
    Self.sentence([caption, titleIsPrivate ? nil : title, detailIsPrivate ? nil : detail, note])
  }
  private static func sentence(_ parts: [String?]) -> String {
    parts.compactMap { $0 }.filter { !$0.isEmpty }.joined(separator: ". ")
  }
}

// MARK: Finances

extension FinanceMoney {
  /// Whole dollars for a label with no room for cents: never more left, or less over, than is true.
  static func shortLeftOrOver(cents: Int, currencyCode: String?, locale: Locale = .current)
    -> String
  {
    let whole = (cents < 0 ? (-cents + 99) / 100 : cents / 100) * 100
    let amount = format(cents: whole, currencyCode: currencyCode, locale: locale)
    return cents < 0 ? "\(amount) over" : "\(amount) left"
  }
}

/// Where a Finances widget opens; each platform maps these to its own links.
enum FinanceWidgetRoute { case overview, setup, budget, goal, bills, settings }

struct FinanceStory {
  let glance: FinanceGlance
  let now: Date
  var timeZone: TimeZone = .current
  var outOfDate = false
  /// On a locked or shared screen nothing drawn may give away an amount, a bill or a goal.
  var hidden = false
  var locale: Locale = .current

  /// Almost gone, or over: the point where a bucket turns amber on the Plan page.
  static func isTight(spent: Int, budget: Int) -> Bool {
    budget > 0 ? Double(spent) / Double(budget) > 0.85 : spent > 0
  }

  private var payday: Int? {
    glance.leftToSpend.flatMap {
      FinanceGlanceText.days(to: $0.untilDate, now: now, timeZone: timeZone)
    }
  }
  private var age: String? {
    outOfDate && glance.state != .notSetUp
      ? FinanceGlanceText.asOf(glance, now: now, timeZone: timeZone, locale: locale) : nil
  }
  private func money(_ cents: Int) -> String {
    FinanceMoney.format(cents: cents, currencyCode: glance.currencyCode, locale: locale)
  }

  /// One line behind the verdict.
  struct Fact: Identifiable {
    var title: String
    var detail: String?
    var route: FinanceWidgetRoute
    var color: ArtColor
    var id: String { "\(route)" }
  }
  /// What is left (unless the verdict just said it), the next bill and the goal. Nothing on a locked
  /// screen, or when nohmi can't tell.
  var facts: [Fact] {
    guard !hidden, glance.state.showsAmounts else { return [] }
    var facts: [Fact] = []
    if let left = glance.leftToSpend, glance.categories.contains(where: { $0.budgetCents > 0 }),
      case let amount = FinanceMoney.leftOrOver(
        cents: left.amountCents, currencyCode: glance.currencyCode, locale: locale),
      verdict().detail?.hasPrefix(amount) != true
    {
      facts.append(
        Fact(
          title: amount,
          detail: FinanceGlanceText.untilPhrase(
            left, now: now, timeZone: timeZone, locale: locale), route: .budget,
          color: ArtColor(0x0fa06b)))
    }
    if glance.nextBill != nil {
      let bill = nextBill()
      facts.append(
        Fact(title: bill.title, detail: bill.detail, route: .bills, color: ArtColor(0x2f7f99)))
    }
    if glance.goal != nil {
      let goal = goal()
      facts.append(
        Fact(title: goal.title, detail: goal.detail, route: .goal, color: ArtColor(0xc98a2b)))
    }
    return facts
  }

  /// Only how far payday is: the one drawing that gives nothing away.
  private func waiting(_ canvas: ArtCanvas) -> [ArtMark] {
    guard glance.state.showsAmounts, let payday, payday >= 0 else { return [] }
    // The glance runs to today only while a due paycheck hasn't shown up.
    return payday == 0
      ? WidgetArt.waitingForPay(canvas) : WidgetArt.days(canvas, untilPayday: payday)
  }

  /// "Am I okay?": the money from today to payday.
  func verdict() -> WidgetStory {
    var story = WidgetStory(
      title: glance.state.headline,
      detail: FinanceGlanceText.line(glance, now: now, timeZone: timeZone, locale: locale),
      note: age, sky: .fog, detailIsPrivate: true)
    switch glance.state {
    case .notSetUp:
      story.sky = .spending
      story.detailIsPrivate = false
    case .cantTell:
      story.art = { canvas, _ in WidgetArt.fog(canvas) }
    case .okay, .headsUp:
      // Green and amber are answers about now, which an old glance can't give.
      story.sky = outOfDate ? .fog : glance.state == .okay ? .okay : .tight
      story.art = { canvas, _ in path(canvas) }
    }
    return story
  }

  private func path(_ canvas: ArtCanvas) -> [ArtMark] {
    guard !hidden, let left = glance.leftToSpend, let payday, payday > 0,
      let days = glance.billsToPayday
    else { return waiting(canvas) }
    let bills = days.compactMap { day in
      FinanceGlanceText.days(to: day.dueDate, now: now, timeZone: timeZone).map {
        WidgetArt.Bill(day: max(0, $0), cents: day.amountCents)
      }
    }
    guard bills.count == days.count,
      let hill = WidgetArt.hill(
        canvas, days: payday, leftCents: left.amountCents, bills: bills, top: age == nil ? 90 : 104)
    else { return waiting(canvas) }
    return WidgetArt.draw(hill, canvas)
  }

  /// How the tanks sit on a wide widget: beside the words, or under them.
  enum Tanks { case beside(from: Double), below }

  /// "Left to spend": the water rises as the budgets are spent. A wide widget gives each its own tank.
  func leftToSpend(medium: Bool, tanks place: Tanks = .beside(from: 132)) -> WidgetStory {
    guard let left = glance.leftToSpend, medium ? glance.state.showsAmounts : glance.state == .okay
    else { return verdict() }
    let until = FinanceGlanceText.untilPhrase(
      left, now: now, timeZone: timeZone, locale: locale)
    let headsUp = glance.state == .headsUp
    var story = WidgetStory(
      caption: headsUp ? glance.state.headline : "Left to spend",
      title: left.amountCents < 0
        ? FinanceMoney.leftOrOver(
          cents: left.amountCents, currencyCode: glance.currencyCode, locale: locale)
        : money(left.amountCents),
      detail: headsUp ? glance.reason ?? until : until, note: age,
      sky: outOfDate ? .fog : .spending, bigTitle: true, titleIsPrivate: true,
      detailIsPrivate: headsUp)
    let categories = glance.categories
    let spent = categories.reduce(0) { $0 + $1.spentCents }
    let budget = categories.reduce(0) { $0 + $1.budgetCents }
    guard !hidden, budget > 0 else {
      story.art = { canvas, _ in waiting(canvas) }
      return story
    }
    if medium {
      story.spoken = categories.map {
        let amount = FinanceMoney.leftOrOver(
          cents: $0.leftCents, currencyCode: glance.currencyCode, locale: locale)
        return "\($0.name), \(amount)"
      }.joined(separator: ". ")
      story.art = { canvas, _ in tanks(canvas, place) }
    } else {
      // The glance names four budgets at most, so four may not be all of them.
      let words =
        "\(money(spent)) of \(money(budget)) "
        + (categories.count < 4 ? "spent" : "in \(categories.count) budgets")
      story.spoken = words
      story.art = { canvas, _ in
        WidgetArt.water(
          Double(spent) / Double(budget), x: 0, y: 0, width: canvas.width, height: canvas.height,
          tight: Self.isTight(spent: spent, budget: budget))
          + [
            .text(
              words, 15, canvas.height - 13, 12.5, anchor: .leading, width: canvas.width - 30)
          ]
      }
    }
    return story
  }

  private func tanks(_ canvas: ArtCanvas, _ place: Tanks) -> [ArtMark] {
    let categories = glance.categories
    let count = Double(categories.count)
    let (left, top): (Double, Double)
    switch place {
    case .beside(let from): (left, top) = (from, 16)
    case .below: (left, top) = (14, 112)
    }
    let gap = canvas.isTall ? 9.0 : 6
    let text = canvas.isTall ? 12.5 : 10.5
    let room = canvas.width - left - 14
    let width = min(canvas.isTall ? room : 92, (room - gap * (count - 1)) / count)
    let start = canvas.width - 14 - width * count - gap * (count - 1)
    return categories.enumerated().flatMap { index, category -> [ArtMark] in
      let x = start + Double(index) * (width + gap)
      let words = FinanceMoney.shortLeftOrOver(
        cents: category.leftCents, currencyCode: glance.currencyCode, locale: locale)
      return WidgetArt.water(
        category.spentFraction, x: x, y: top, width: width, height: canvas.height - top - 16,
        radius: 14,
        tight: Self.isTight(spent: category.spentCents, budget: category.budgetCents))
        + [
          .text(
            category.name, x + width / 2, canvas.height - (canvas.isTall ? 45 : 41), text,
            width: width - 6),
          .text(
            words, x + width / 2, canvas.height - (canvas.isTall ? 29 : 27), text, bold: false,
            width: width - 2),
        ]
    }
  }

  /// "Next bill": one dot for each day until payday, with the bill standing on its day.
  func nextBill() -> WidgetStory {
    if glance.state == .notSetUp { return verdict() }
    guard let bill = glance.nextBill else {
      return WidgetStory(
        title: "No bill coming up", detail: "Bills you confirm in Finances show here.", note: age,
        sky: outOfDate ? .fog : .ground, art: { canvas, _ in waiting(canvas) })
    }
    let amount = FinanceMoney.format(
      cents: bill.amountCents, currencyCode: bill.currencyCode ?? glance.currencyCode,
      locale: locale)
    let due = FinanceGlanceText.due(bill, now: now, timeZone: timeZone, locale: locale)
    let short = bill.coveredBeforePayday == false
    let covered = bill.coveredBeforePayday.map {
      $0 ? "You\u{2019}re covered." : "Not covered before payday."
    }
    let day = FinanceGlanceText.days(to: bill.dueDate, now: now, timeZone: timeZone)
    return WidgetStory(
      title: hidden ? "Next bill" : "\(bill.name), \(amount)",
      detail: [due.map { "\($0)." }, hidden || outOfDate ? nil : covered].compactMap { $0 }
        .joined(separator: " "),
      note: age, sky: outOfDate ? .fog : short ? .tight : .ground,
      titleIsPrivate: !hidden,
      art: { canvas, _ in
        guard let day else { return waiting(canvas) }
        let payday = glance.state.showsAmounts ? payday.flatMap { $0 > 0 ? $0 : nil } : nil
        return WidgetArt.days(canvas, untilPayday: payday, bill: max(0, day))
      })
  }

  /// "Goal": how far up the mountain the savings are.
  func goal() -> WidgetStory {
    if glance.state == .notSetUp { return verdict() }
    guard let goal = glance.goal else {
      return .message(
        "No goal yet", "Add a savings goal in Finances to follow it here.", sky: .summit)
    }
    if hidden {
      return WidgetStory(
        title: "Your goal", detail: "Unlock to see it", sky: .summit,
        art: { canvas, _ in WidgetArt.summit(canvas, share: nil) })
    }
    return WidgetStory(
      title: goal.name,
      detail: FinanceGlanceText.goalProgress(
        goal, currencyCode: glance.currencyCode, locale: locale),
      note: age ?? FinanceGlanceText.goalDate(goal, locale: locale),
      sky: outOfDate ? .fog : .summit, titleIsPrivate: true, detailIsPrivate: true,
      art: { canvas, _ in
        WidgetArt.summit(
          canvas, share: glance.currencyCode == nil ? nil : goal.savedFraction)
      })
  }
}

// MARK: Mail

enum MailStory {
  /// A person's own color, the same as their picture in Mail (sender-avatar.tsx).
  static func color(_ address: String) -> ArtColor {
    let colors: [UInt32] = [0xd4005a, 0x7928ff, 0x235ec5, 0x23784f, 0x89501b]
    let hash = address.trimmingCharacters(in: .whitespaces).lowercased().utf16.reduce(
      UInt32(0)
    ) { $0 &* 31 &+ UInt32($1) }
    return ArtColor(colors[Int(hash % UInt32(colors.count))])
  }
  static func initial(_ name: String) -> String {
    name.first { $0.isLetter || $0.isNumber }.map { String($0).uppercased() } ?? ""
  }
  static func handled(_ glance: MailGlance) -> String? {
    glance.counts.handledToday > 0 ? "\(glance.counts.handledToday) handled today" : nil
  }
  /// "today", "yesterday", "Sunday" or "Dec 5".
  static func since(
    _ raw: String, now: Date, timeZone: TimeZone = .current, locale: Locale = .current
  ) -> String? {
    guard let at = parseDate(raw) else { return nil }
    let ago = days(from: at, to: now, timeZone: timeZone)
    if ago <= 0 { return "today" }
    if ago == 1 { return "yesterday" }
    let f = DateFormatter()
    f.timeZone = timeZone
    f.locale = locale
    f.setLocalizedDateFormatFromTemplate(ago < 7 ? "EEEE" : "MMMd")
    return f.string(from: at)
  }
  static func days(from start: Date, to now: Date, timeZone: TimeZone = .current) -> Int {
    var calendar = Calendar(identifier: .gregorian)
    calendar.timeZone = timeZone
    return calendar.dateComponents(
      [.day], from: calendar.startOfDay(for: start), to: calendar.startOfDay(for: now)
    ).day ?? 0
  }
  private static func age(_ glance: MailGlance, stale: Bool, timeZone: TimeZone) -> String? {
    guard stale else { return nil }
    return MailGlanceText.checkedTime(glance.checkedAt, timeZone: timeZone).map { "As of \($0)" }
      ?? "May be outdated"
  }
  /// Nobody to name: an open question until Mail has checked, and never an all clear from an old
  /// answer.
  private static func nobody(
    _ glance: MailGlance, stale: Bool, title: String, detail: String?, timeZone: TimeZone
  ) -> WidgetStory {
    if glance.checkedAt == nil {
      return .message("Your mail is on its way", "nohmi is checking your inbox.")
    }
    if stale {
      return .message(
        "Mail may have changed",
        MailGlanceText.checkedTime(glance.checkedAt, timeZone: timeZone).map { "Last checked \($0)" }
      )
    }
    return WidgetStory(
      title: title, detail: detail, sky: .mail,
      art: { canvas, _ in
        if canvas.isTall {
          let (middle, y) = (canvas.width / 2, canvas.height * 0.58)
          return WidgetArt.rings(middle, y, 1.6)
            + WidgetArt.envelope(x: middle - 84, y: y - 62, width: 168)
        }
        let middle = canvas.width > 250 ? canvas.width - 85 : canvas.width / 2
        return WidgetArt.rings(middle, 130)
          + WidgetArt.envelope(x: middle - 52, y: 87, width: 104)
      })
  }

  /// "3 people are waiting on you". People are counted only when the glance named every one.
  static func waiting(_ glance: MailGlance) -> String {
    let total = max(glance.counts.needReply, glance.needsReply.count)
    if total > glance.needsReply.count { return "\(total) emails need a reply" }
    let people = Set(glance.needsReply.map { $0.from.address.lowercased() + "|" + $0.from.display })
    if people.count == 1, let first = glance.needsReply.first {
      return "\(first.from.display) is waiting"
    }
    return "\(people.count) people are waiting on you"
  }

  enum Size { case small, medium, large }
  static func needsYou(
    _ glance: MailGlance, stale: Bool, now: Date, size: Size, hidden: Bool = false,
    timeZone: TimeZone = .current, locale: Locale = .current
  ) -> WidgetStory {
    guard let first = glance.needsReply.first else {
      return nobody(
        glance, stale: stale, title: "Nobody\u{2019}s waiting", detail: handled(glance),
        timeZone: timeZone)
    }
    let more = max(glance.counts.needReply, glance.needsReply.count) - 1
    let name = first.from.display
    var story = WidgetStory(
      title: size == .medium ? waiting(glance) : "\(name) is waiting",
      note: age(glance, stale: stale, timeZone: timeZone), sky: stale ? .fog : .mail,
      titleIsPrivate: true, detailIsPrivate: true)
    switch size {
    case .small:
      story.detail = [
        first.subject,
        since(first.waitingSince, now: now, timeZone: timeZone, locale: locale).map {
          "since \($0)"
        },
      ].compactMap { $0 }.filter { !$0.isEmpty }.joined(separator: ", ")
      story.detailLines = 1
      // Two lines of title leave room for one more: how old it is matters most.
      if story.note != nil { story.detail = nil }
    case .medium: break
    case .large:
      let others = more == 1 ? "And 1 more email." : more > 1 ? "And \(more) more emails." : nil
      story.detail = [others, handled(glance).map { "\($0)." }].compactMap { $0 }
        .joined(separator: " ")
    }
    if hidden {
      story.title = more > 0 ? "\(more + 1) emails need a reply" : "1 email needs a reply"
      story.detail = nil
      (story.titleIsPrivate, story.detailIsPrivate) = (false, false)
    }
    let color = color(first.from.address)
    story.art = { canvas, _ in
      switch size {
      case .small:
        return WidgetArt.rings(canvas.width / 2, 140)
          + WidgetArt.letter(
            x: canvas.width / 2 - 61, y: 122, width: 122, bottom: canvas.height + 30, others: more,
            initial: hidden ? "" : initial(name), color: color)
      case .medium: return WidgetArt.rings(canvas.width / 2, 170, 1.7)
      case .large:
        return WidgetArt.rings(canvas.width / 2, 176 + (canvas.height - 250) / 2, 1.7)
          + WidgetArt.letter(
            x: canvas.width / 2 - 100, y: 160 + (canvas.height - 250) / 2, width: 200,
            bottom: canvas.height, others: more,
            initial: hidden ? "" : initial(name), color: color, name: hidden ? nil : name,
            subject: hidden ? nil : first.subject)
      }
    }
    return story
  }

  /// The envelope beside "Hear from Priya Shah?".
  static func newSender(_ glance: MailGlance, stale: Bool, timeZone: TimeZone = .current)
    -> WidgetStory
  {
    guard let sender = glance.nextNewSender else {
      return nobody(
        glance, stale: stale, title: "No one new", detail: "New senders wait here for your yes.",
        timeZone: timeZone)
    }
    let count = max(1, glance.counts.newSenders)
    let name = senderName(sender)
    return WidgetStory(
      title: count == 1 ? "Someone new" : "\(count) new people",
      note: age(glance, stale: stale, timeZone: timeZone), sky: stale ? .fog : .mail,
      art: { canvas, _ in
        WidgetArt.rings(64, 130) + WidgetArt.envelope(x: 16, y: 84, width: 96)
          + WidgetArt.stamp(
            x: 82, y: 76, initial: initial(name), color: color(sender.address))
      })
  }
  static func senderName(_ sender: MailGlanceNewSender) -> String {
    MailGlancePerson(name: sender.name, address: sender.address).display
  }

  /// "Kim hasn't replied": one dot for each day the letter has been out.
  static func waitingOn(
    _ glance: MailGlance, stale: Bool, now: Date, hidden: Bool = false,
    timeZone: TimeZone = .current
  ) -> WidgetStory {
    guard let first = glance.waitingOn.first else {
      return nobody(
        glance, stale: stale, title: "Everyone has replied",
        detail: "You\u{2019}re not waiting on anyone.", timeZone: timeZone)
    }
    let out = parseDate(first.since).map { days(from: $0, to: now, timeZone: timeZone) }
    let long = out.map { $0 <= 0 ? "Since today" : $0 == 1 ? "1 day" : "\($0) days" }
    let count = max(glance.counts.waiting, glance.waitingOn.count)
    return WidgetStory(
      title: hidden
        ? "Waiting on \(count) \(count == 1 ? "reply" : "replies")"
        : "\(first.person.display) hasn\u{2019}t replied",
      detail: [long, hidden ? nil : first.subject].compactMap { $0 }.filter { !$0.isEmpty }
        .joined(separator: ", "),
      note: age(glance, stale: stale, timeZone: timeZone), sky: stale ? .fog : .mail,
      titleIsPrivate: !hidden, detailIsPrivate: !hidden,
      art: { canvas, _ in
        WidgetArt.rings(canvas.width - 20, canvas.floor - 50, canvas.isTall ? 1.4 : 1)
          + (out.map { WidgetArt.flight(canvas, days: max(0, $0)) } ?? [])
      })
  }
}

// MARK: Calendar

struct CalendarStory {
  let today: CalendarNow
  let moment: CalendarNow.Moment
  let now: Date
  var stale = false
  /// False where the widget is drawn too rarely for "in 42 min" to stay true.
  var countsDown = true

  private var zone: String { today.timeZone }
  private func clock(_ at: Date) -> String { TodayHeadline.clock(at, timeZone: zone) }
  private func hour(_ at: Date) -> Double { TodayHeadline.hour(at, timeZone: zone) }

  /// "in 42 min", or "at 10:30" when it is more than an hour away.
  func when(_ start: Date) -> String {
    let minutes = Int((start.timeIntervalSince(now) / 60).rounded(.up))
    return countsDown && minutes <= 60 ? "in \(max(1, minutes)) min" : "at \(clock(start))"
  }

  /// Hours into today; an event that runs past midnight ends with the day.
  private func bar(_ start: Date?, _ end: Date?, yours: Bool = true) -> WidgetArt.Bar? {
    guard let start, let end, end > now, end > start else { return nil }
    let from = start < now && hour(start) > hour(now) ? 0 : hour(start)
    let to = hour(end)
    return WidgetArt.Bar(start: from, end: to > hour(now) && to > from ? to : 24, yours: yours)
  }
  var bars: [WidgetArt.Bar] {
    events.compactMap { bar($0.start, $0.end, yours: $0.canBeNext) }
  }
  private var free: [WidgetArt.Bar] {
    guard moment.hasCompleteAvailability, !stale else { return [] }
    return today.freeBlocks.compactMap {
      bar($0.start.map { max($0, now) }, $0.end)
    }
  }
  private var laterCount: Int {
    moment.rows.filter {
      if case .event(let event) = $0 { return event.canBeNext }
      return false
    }.count
  }
  private var checked: String? {
    guard stale else { return nil }
    return parseDate(today.generatedAt).map { "Last checked \(clock($0))" } ?? "May be outdated"
  }

  /// "Calendar next": the one event, over the `hours` ahead or, with none given, the whole day.
  func story(medium: Bool, hours: Double? = nil) -> WidgetStory {
    var story = WidgetStory(title: "", note: checked, sky: stale ? .fog : .calendar, detailLines: medium ? 2 : 1)
    var open = false
    if let next = moment.next, let start = next.start {
      let hours = start.timeIntervalSince(now) / 3600
      if moment.current == nil, hours >= 2, moment.hasCompleteAvailability, !stale {
        open = true
        story.title = "Free until \(clock(start))"
        let then = next.title == "Busy" ? "Then you\u{2019}re busy" : "Then \(next.title)"
        story.detail = medium ? "\(then). \(rest ?? "")" : then
      } else if medium {
        story.title = "\(next.title) \(when(start))"
        story.detail = rest
      } else {
        story.title = next.title
        story.detail = when(start)
      }
    } else if let current = moment.current, let end = current.end {
      story.title = current.title
      story.detail = medium ? "Until \(clock(end)). \(rest ?? "Nothing after.")" : "until \(clock(end))"
      if stale || !moment.hasCompleteAvailability { story.detail = "until \(clock(end))" }
    } else if moment.hasCompleteAvailability, !stale {
      open = true
      story.title = "Nothing left today"
      story.detail = medium ? rest : nil
    } else {
      story.title = stale ? "Your day may have changed" : "No more events shown"
      story.detail = stale ? nil : "Some calendars aren\u{2019}t checked."
    }
    story.detail = story.detail?.trimmingCharacters(in: .whitespaces)
    story.art = sky(hours: hours ?? (medium ? nil : 5), showsFree: medium || open)
    return story
  }

  /// "Calendar now": all that is left of the day, and the time worth planning around.
  /// `short` leaves the free time to the drawing, where there is no room to say it.
  func day(short: Bool = false) -> WidgetStory {
    var story = WidgetStory(title: "", note: checked, sky: stale ? .fog : .calendar)
    let count = events.filter(\.canBeNext).count
    if stale {
      story.title = "Your day may have changed"
    } else if count > 0 {
      story.title = left(count)
      story.detail = short ? nil : also
    } else if moment.hasCompleteAvailability {
      story.title = "Nothing left today"
      story.detail = short ? nil : also
    } else {
      story.title = "No more events shown"
      story.detail = "Some calendars aren\u{2019}t checked."
    }
    story.art = sky(hours: nil, showsFree: true)
    return story
  }
  private func left(_ count: Int) -> String {
    let words = ["One", "Two", "Three", "Four", "Five", "Six", "Seven", "Eight", "Nine"]
    return "\(count <= words.count ? words[count - 1] : "\(count)") \(count == 1 ? "thing" : "things") left today"
  }

  /// `hours` ahead of now, or the whole day.
  private func sky(hours: Double?, showsFree: Bool) -> (ArtCanvas, Bool) -> [ArtMark] {
    let at = hour(now)
    let (bars, blocks) = (bars, showsFree ? free : [])
    let nextEnd = moment.next?.end.map(hour)
    let faded = stale
    return { canvas, plain in
      let small = canvas.width < 250 && !canvas.isTall
      var (from, to) = (min(7, at.rounded(.down)), 23.0)
      if let hours {
        from = min(24 - hours, at.rounded(.down))
        to = from + hours
        if let nextEnd, nextEnd > to { to = min(24, nextEnd.rounded(.up)) }
      } else if at > 22 {
        (from, to) = (18, 24)
      }
      return WidgetArt.daySky(
        .init(
          from: from, to: to, now: at, bars: bars, free: blocks,
          top: canvas.isTall ? 64 : small ? 52 : 46, barLift: small ? 54 : 58,
          barHeight: small ? 28 : 30, plain: plain || faded), canvas)
    }
  }

  // MARK: What the larger sizes list

  /// Everything of today that isn't over, in order.
  private var events: [CalendarNow.Event] {
    moment.now + (moment.next.map { [$0] } ?? [])
      + moment.rows.compactMap {
        if case .event(let event) = $0 { return event }
        return nil
      }
  }
  /// When a line starts, for putting others' events back among the person's own.
  private static func start(_ row: CalendarNow.Row) -> Date {
    switch row {
    case .event(let event): return event.start ?? .distantFuture
    case .free(let until, let minutes): return until.addingTimeInterval(-Double(minutes) * 60)
    }
  }
  struct Line: Equatable, Identifiable {
    var id: String
    var title: String
    var detail: String
    /// The event it stands for; nil for free time.
    var event: CalendarNow.Event?
  }
  /// The day's events, with its free time between them unless only events are asked for.
  func lines(freeTime: Bool) -> [Line] {
    let running = Set(moment.now.map(\.id))
    func line(_ event: CalendarNow.Event) -> Line? {
      guard let start = event.start, let end = event.end else { return nil }
      return Line(
        id: event.id, title: event.title,
        detail: running.contains(event.id)
          ? "Until \(clock(end))" : "\(clock(start)) to \(clock(end))", event: event)
    }
    guard freeTime, !stale else {
      return events.sorted { ($0.start ?? .distantFuture) < ($1.start ?? .distantFuture) }
        .compactMap(line)
    }
    let ahead = (moment.next.map { [.event($0)] } ?? []) + moment.rows
    return moment.now.compactMap(line)
      + ahead.sorted { Self.start($0) < Self.start($1) }.compactMap { row in
        switch row {
        case .event(let event): return line(event)
        case .free(let until, let minutes):
          return minutes < 30
            ? nil
            : Line(
              id: row.id, title: "Free until \(clock(until))",
              detail: minutes < 60
                ? "\(minutes) min"
                : minutes % 60 == 0
                  ? "\(minutes / 60) h" : "\(minutes / 60) h \(minutes % 60) min", event: nil)
        }
      }
  }

  /// "3 more today. Free from 3:45 to 7." A day with no room to eat or stop says so instead.
  private var rest: String? {
    let more = laterCount
    let count = more == 0 ? nil : more == 1 ? "1 more today." : "\(more) more today."
    let said = [count, also].compactMap { $0 }
    return said.isEmpty ? nil : said.joined(separator: " ")
  }
  private var also: String? {
    guard !stale else { return nil }
    if let flag = moment.flag {
      switch flag {
      case .noMealRoom(let meal): return "No room for \(meal)."
      case .noBreak(_, let until): return "No break until \(clock(until))."
      }
    }
    guard moment.hasCompleteAvailability else { return nil }
    let blocks = today.freeBlocks.compactMap { block -> (Date, Date)? in
      guard let start = block.start, let end = block.end, end > now else { return nil }
      return (max(start, now), end)
    }
    // The longest hour or more is the one worth planning around.
    guard
      let long = blocks.max(by: { $0.1.timeIntervalSince($0.0) < $1.1.timeIntervalSince($1.0) }),
      long.1.timeIntervalSince(long.0) >= 3600
    else { return nil }
    return long.0 <= now
      ? "Free until \(clock(long.1))." : "Free from \(clock(long.0)) to \(clock(long.1))."
  }
}

// MARK: Today

enum TodayStory {
  static func story(_ headline: TodayHeadline, hour: Double, bars: [WidgetArt.Bar]) -> WidgetStory {
    let sky: WidgetSky
    switch headline.sky {
    case .dawn: sky = .dawn
    case .day: sky = .day
    case .night: sky = .night
    case .unknown: sky = .fog
    }
    return WidgetStory(
      title: headline.title, detail: headline.detail, sky: sky, titleIsPrivate: true,
      art: { canvas, plain in
        WidgetArt.dayArc(
          canvas, now: hour, bars: sky == .fog ? [] : bars,
          ink: plain || !sky.isPale ? .white : .ink, night: sky == .night, plain: plain,
          muted: sky == .fog)
      })
  }
}

// MARK: Tasks

struct TasksStory {
  var open: Int
  /// Nil when what was finished couldn't be counted: then only what is left is drawn.
  var finished: Int?

  var isDone: Bool { open == 0 && (finished ?? 0) > 0 }
  /// The number under the arch, and its word.
  var number: (value: Int, word: String)? {
    if open > 0 { return (open, "left") }
    return isDone ? (finished ?? 0, "done") : nil
  }
  var stones: WidgetArt.Stones { WidgetArt.stones(done: finished ?? 0, open: open) }
  var spoken: String {
    let left = open == 0 ? "Clear for today" : "\(open) left today"
    guard let finished, finished > 0 else { return left }
    let each = stones.each > 1 ? ". Each stone is up to \(stones.each) items" : ""
    return "\(left). \(finished) finished\(each)"
  }

  func art(center: ArtPoint, radius: Double, stone: Double, plain: Bool) -> [ArtMark] {
    guard let number else { return [] }
    return WidgetArt.arch(stones, center: center, radius: radius, stone: stone)
      + [
        .text("\(number.value)", center.x, center.y - 4, 40, width: radius * 1.5),
        .text(number.word, center.x, center.y + 13, 13, bold: false),
      ]
  }
}
