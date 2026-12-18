# Calendar

## Purpose (Dec 4)

Calendar answers **"what's next?"** first, then "what am I doing today?", then anything tomorrow or
this week that affects today (a project due, ongoing work). It highlights free hours and helps
people think through the day: meals, daily must-dos, burnout. With an agent it can be proactive,
for example suggesting a place to eat out if a goal says "get out of the house more".

"Every calendar in one place" is enough for Grant to switch.

## Decided

- Dec 6 ("yes to all"): Calendar opens on a "now" screen, not the grid. Setup asks the shape of
  the day (wake, meals, work hours) with no agent. Meal, break and overload flags work without an
  agent. Tasks and reminders show by default with one-tap off. Reuse Mail's single "how often may
  nohmi interrupt" setting. Connect the agent first, then confirm on real data. Agent-held time
  stays in nohmi unless pushed to Google or iCloud. Same decision cards as Mail. Memory-based
  suggestions are agent-only. Outlook deferred December 18. Availability and booking links later.
- Dec 7 (widgets and Siri, all as recommended): iPhone small "next", medium "now" and two lock
  screen widgets; a Mac Calendar widget and a menu bar countdown; then a Live Activity. Two Siri
  phrases: "what's next" and "when am I free today".
- Dec 8: Calendar adds events itself only when Mail shows an agreed or given time, never picks
  times, has Undo, and asks before anything that reaches other people. It finds conflicts across
  mail and tasks.
- One Mac menu bar item is shared with Today (agent agreement, Dec 7): the title is the needs-you
  count, then the next event only if it is within 60 minutes or running.

## December 18 planning defaults

Keep suggested holds tentative and local. Quietly recalculate after a material change.
Preserve hard commitments, deadlines and explicit priorities ahead of flexible work.
Under a specific opt-in, move a flexible private reservation inside the approved window
with fresh checks and Undo. Ask before moving anything else or creating an external
commitment. Keep agreed-time extraction from Mail separate from selecting a planning slot.

## Built

- The "now" calculation, join links and privacy redaction, Mac Calendar widget, menu bar countdown,
  iPhone widgets and two Siri phrases (PRs 465, 469, 472, 503, 507, 511, 521; merged Dec 10).
- All-day dates fix (569). Calendar agent (633).

## Still open

- Today's glance computes its own "next event" instead of using Calendar's answer.
- Not built: Siri actions (add event, hold time, join), Live Activity, held time blocks.
- Widgets, Siri phrases and the menu bar title are not verified on a real device.
