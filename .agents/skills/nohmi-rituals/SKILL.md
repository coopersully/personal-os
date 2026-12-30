---
name: nohmi-rituals
description: Design, build or review nohmi rituals and the Today workspace, including morning and evening check-ins, daily briefings, weekly planning, Live Activities and any recurring routine the person sees. Use when touching rituals, Today, daily or weekly planning, habits, check-ins or anything that asks for the person's attention on a schedule.
---

# nohmi rituals and Today

Apply the repository [tracking lifecycle](../../../docs/engineering/work-context.md#mandatory-tracking-lifecycle)
to assigned durable work; pure discussion creates no tracking work. Design changes also follow
[`nohmi-feature-design`](../nohmi-feature-design/SKILL.md) and the
[design principles](../../../docs/design/principles.md).

## What they are for

Today helps the person orient to the day, protect the commitment that matters now, and make the next
few decisions without rebuilding their plan. Rituals are the moments nohmi offers to help with that.
Both exist to remove effort from the day. If a ritual becomes something to dread, it has failed.

## Settled direction

- **Nothing is required.** nohmi ships good defaults (a morning and an evening ritual), but the person
  can turn any ritual off, skip it, or add their own with any cadence or trigger. Skipping never
  breaks anything or triggers nagging.
- **Never take over the screen.** The full-screen morning ritual failed: Cooper snoozed it every
  day. A due ritual rests as a card the person opens when ready, and it never expands by itself
  (NOH-59). In the Expo app it is one short line of blurred glass, last in Today's header over the
  weather's landscape, and tapping anywhere on it opens the ritual (Dec 30). On the web it sits at the top of Today; nothing floats
  there. On the Mac a floating card is opt-in and off by default; the menu bar dot is the signal.
- **Any order, and every step does something.** An opened ritual shows all its steps as tiles and
  the person does any of them next, or finishes early (Dec 24). A step should let the person act
  (pick from To-do, sort the day, set a reminder, rate, write) before it asks for a typed answer.
  See the [spec](../../../docs/design/redesigns/rituals/spec.md#card-and-opened-ritual-cooper-december-24-2026).
- **No guilt mechanics.** Skip is one tap with Undo: no dialog, no hold, no count. Snooze is gone.
  A quiet streak number stays; it never warns, and a missed day resets it quietly. The 7-day dots
  go. History stays as quiet information.
- **Today is a briefing, not a dashboard:** needs you → coming up → handled for you. Each item is a
  concrete title, one useful line of context, and one tap to the evidence and next action. See the
  [Today page spec](../../../docs/design/pages/today.md).
- **Today composes; workspaces own.** Today summarizes and links to Mail, Tasks, Calendar and
  Finances records. It never copies their records or their expert logic.
- **Weekly planning (Sunday)** has the agent propose tasks into calendar slots; the person swipes to
  accept or skip each one. A daily checklist card clears as items are done.
- **Tactile completion.** Checking things off gets haptics, a small sound and an animation, and the
  list visibly clears.

## Current contract vs. target

Cooper settled Today and rituals on December 7, 2026, and refined rituals on December 8 in the
[rituals spec](../../../docs/design/redesigns/rituals/spec.md#decisions-cooper-december-8); the
December 8 answers win. The target is recorded in
[master design 6.2](../../../docs/product/master-design.md#62-today-the-daily-operating-surface),
the ritual part of 6.6 and the [Today page spec](../../../docs/design/pages/today.md#briefing-decisions-december-7-2026).
None of it is shipped until the implementation log says so. In short:

- Title first, saying what the day needs (“2 things need you before 10:30”, “You’re clear until
  4:00”) and never a check time, then
  needs you (at most 5), up to 3 checkable Tasks checklist items, the next event with leave-by
  (no timeline), and handled for you.
- Unconnected or failed sources never count as clear. A source that fell behind is a dismissible
  alert; the page has no check-time lines and no section title without something under it.
- No agent: fixed order (overdue, timed today, due today). Ranking with reasons, the decision
  stack and ritual pre-fill appear only after an agent is added.
- Rituals are resting cards everywhere, including iPhone. People can make their own rituals;
  each is owned by Today or one workspace (Today owns morning and evening, Tasks the Sunday plan,
  Finances the payday stack).
- One morning notification daily, quiet days included, default 7:30, with an off switch. Every
  ritual also sends one notification when due, with a switch per ritual; the morning check-in
  rides on the morning notification. Live Activity is on by default only for morning, evening,
  Sunday plan and payday.
- One glance payload feeds widgets, the notification, the Mac menu bar and Siri. Locked
  surfaces show counts only unless titles are opted in.
- Siri: “What needs me today in nohmi?”, “Play my nohmi briefing”, “Add to nohmi: …” (Tasks
  inbox without an agent). Siri reads only. On a locked phone it says counts only unless titles
  are opted in.

The master design still records the shipped full-viewport ritual, 30-second skip hold, snooze,
streak warnings and 7-day strip as current implementation. Don't copy them into new surfaces; don't
claim the new behavior shipped until the [implementation
log](../../../docs/product/implementation-log.md) says so. The [rituals
plan](../../../docs/implementation/plans/2026-09-29-morning-night-rituals.md) records how the
original ritual was built.

## Designing a ritual or Today change

1. Answer the feature filter: what does the person actually want to know at this moment, and how
   much effort will they spend? Usually a glance.
2. Design the quiet state first: nothing needs you, with what's handled shown honestly. Never
   present missing data as an all-clear.
3. Make every ask a yes or no, or a swipe-card stack, with the recommended answer first.
4. Offer, never interrupt: a card, a Live Activity, or a notification the person chose. Respect
   quiet hours and the person's notification settings.
5. Make it skippable and editable in one step, and make custom rituals as easy as the defaults.
6. Benchmark Sunsama, Things' Today view and Live Activities (see the
   [benchmarks](../nohmi-feature-design/references/benchmarks.md)).

## Review checklist

1. Can the person ignore this completely without anything breaking or nagging?
2. Does anything cover the screen or open by itself?
3. Is each item one concrete line with one tap to act?
4. Are skips and misses quiet, with no guilt copy?
5. Does Today link to workspace records instead of owning them?
