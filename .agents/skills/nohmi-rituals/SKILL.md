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
  (NOH-59 browser redesign). The next step on iPhone is a persistent card or Live Activity.
- **No guilt mechanics.** Skip is one ordinary confirmation, not a 30-second hold. Streaks and
  history may stay as quiet information, never as pressure or warnings.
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

[master-design: Morning and evening rituals](../../../docs/product/master-design.md) still describes
the earlier full-viewport ritual, the 30-second skip hold and streak warnings. The forgiving card
in NOH-59 changes that and must update the master design in the same change when it ships. Don't
copy the older behavior into new surfaces; don't claim the new behavior shipped until the
[implementation log](../../../docs/product/implementation-log.md) says so. The
[rituals plan](../../../docs/implementation/plans/2026-09-29-morning-night-rituals.md) records how the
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
