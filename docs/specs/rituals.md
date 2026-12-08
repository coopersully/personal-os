# Rituals

- **Status:** Draft, December 8, 2026
- **Owner:** Cooper
- **Related:** Today decisions (draft PR 502), ritual resting card (draft PR 509), iPhone Today
  (draft PR 515), ritual Live Activity (draft PR 518), Sunday plan (draft PR 473), workspace
  agents (draft PR 525), [rituals skill](../../.agents/skills/nohmi-rituals/SKILL.md)

This spec plans the rituals redo. It covers what a ritual is for, what one is made of, how the
person makes and changes one, how agents fill one in ahead of time, and how it looks on iPhone,
Mac and the web. It ends with yes/no questions, each with a recommended answer.

## The problem

Rituals were built in September as a full-screen morning and evening checklist on the Mac. Cooper
snoozed the morning one every day. The parts that made it feel like a penalty were the takeover,
the 30-second hold to skip, the 72-hour snooze count and the "your streak will end" warning.

The December 7 Today decisions already settled the direction: a due ritual rests as a card, never
covers the screen, and skipping is one ordinary tap. What is still missing:

- A ritual can only be "morning" or "night". The database refuses any other kind, so there is no
  way to make your own ritual. The Sunday plan (Tasks, PR 473) was built as its own card, and the
  payday view in Finances is its own screen, each with its own scheduling and skip rules.
- Every answer is typed by hand, even when nohmi already knows it. "What are your top three today?"
  asks you to rebuild a list that Tasks already has.
- The iPhone has ritual settings and history but no way to actually do a ritual. That is in PR 515
  and PR 518, which are not merged.
- Steps are only questions. A ritual can't show you something, such as today's first meeting or
  yesterday's spending, and it can't hold a few yes/no decisions.

## Purpose

A ritual is a short, regular moment where nohmi helps you look at one part of your life and make
the few decisions it needs, in under two minutes. It exists to take effort out of the day. If you
start dreading one, it has failed.

The test for any ritual: what would you want to know or decide at this moment, and would you miss
the ritual if it disappeared? If nobody would miss it, it shouldn't ship as a default.

## What a ritual is

A ritual has five parts.

| Part | What it is | Example |
| --- | --- | --- |
| Name | A plain title | "Morning check-in" |
| Owner | Today or one workspace. The owner decides where the ritual's card shows and which agent pre-fills it | Today owns morning and evening. Tasks owns the Sunday plan. Finances owns the payday stack |
| When | A time and days, or an event | 7:30 every weekday. Sunday at 6 PM. When a paycheck lands |
| Steps | 1 to 7 short steps, in order | See below |
| Window | How long it stays due before it quietly ends | Until the next ritual is due, or end of day |

### Kinds of step

There are three kinds of step. Today's six answer types (checkbox, short text, time, date, number,
multiple choice) all become the first kind.

1. **Ask.** A question you answer. "Did you take your meds?" (checkbox). "One thing that would make
   today good?" (short text). "How did you sleep?" (multiple choice).
2. **Show.** A live view of one workspace, read-only, with a tap to the real record. "Today's
   first 3 tasks." "Next meeting and when to leave." "Spent yesterday." "Left to spend this week."
   Show steps are always answered; there is nothing to fill in.
3. **Decide.** A short stack of yes/no cards from one workspace, with the recommended answer first
   and Undo on every one. "Plan these 4 tasks into this week?" "Move $200 to savings?" A Decide step
   is done when the stack is empty or you tap Done. Skipped cards stay where they came from.

A step can be optional and can run only on some days, as it can today.

### The defaults nohmi ships

| Ritual | Owner | When | Steps | On by default |
| --- | --- | --- | --- | --- |
| Morning check-in | Today | 7:30, every day | Show: today at a glance. Ask: one thing that would make today good. Decide: anything that needs you this morning | Offered in Today setup, off if skipped |
| Evening wind-down | Today | 9:00 PM, every day | Show: what got done. Decide: move or drop what didn't. Ask: anything on your mind? | Offered in Today setup, off if skipped |
| Sunday plan | Tasks | Sunday, 6:00 PM | Decide: which tasks get time this week (Tasks picks what, Calendar picks when) | Offered in Tasks setup |
| Payday | Finances | When a paycheck lands | Show: what came in and what's due before the next one. Decide: where the money goes | Offered in Finances setup |

Medication, journaling and anything else personal is never added for you. Setup offers them as
one-tap extras you can add.

### What a ritual is not

- Not a task. A task is done once. A ritual comes back. Tasks stay in Tasks.
- Not a reminder. A reminder pings you about one thing. A ritual rests until you're ready.
- Not a habit tracker. Answers are kept as quiet history, never scored.

## How a ritual behaves

- **It is offered, never imposed.** When a ritual is due, a card appears where its owner lives
  (Today for morning and evening, the Tasks tab for the Sunday plan, and so on), and Today shows a
  small "Morning check-in · 3 steps" row. Nothing opens by itself or covers the screen.
- **Nothing breaks if you ignore it.** When the window ends, the ritual quietly ends as "not done".
  No notification follows up, nothing counts misses, and the next one replaces it. Old rituals
  never pile up.
- **Skip is one tap with Undo.** No confirmation dialog, no hold, no count.
- **Done is automatic.** When every required step has an answer, the ritual is done. No separate
  "Complete" button.
- **Answers save as you go.** Closing halfway keeps what you've answered until the window ends.
- **One notification at most, and only if you chose it.** The morning briefing notification (Today
  decision 8) mentions the morning check-in when it's on. Other rituals don't notify unless you
  turn that on for that ritual. On iPhone the due ritual is a Live Activity instead (Today decision
  16).
- **History is quiet.** A ritual's page shows the last 7 days as dots (done, skipped, not done,
  not scheduled) and lets you read past answers. No streak number, no warnings.

## How a ritual is created and edited

### Creating

There are three ways in, and they all end in the same place: a draft ritual you look at and turn
on.

1. **During setup.** Today's setup asks "Morning check-in at 7:30?" and "Evening wind-down at
   9:00?" as yes/no, on the real ritual, as decided December 7. Tasks and Finances setup each offer
   their ritual the same way.
2. **From a template.** Settings > Rituals > New ritual shows a short list: Weekly review, Friday
   wins, Workout check-in, Monthly money check, Blank. Picking one opens the draft.
3. **By saying it.** In any chat with an agent, or with "Add to nohmi": "every Friday at 5, ask me
   for three wins from the week." The agent drafts the ritual and shows it as a yes/no card:
   "Add Friday wins, Fridays at 5:00 PM, 1 step?" Nothing is created until you say yes.

### Editing

The editor is the ritual itself, not a form about it.

- Tap a step's text to change it. Drag to reorder. Swipe left to delete, with Undo.
- "Add step" asks one question first, "Ask, Show or Decide?", then offers the choices for that
  kind. Show and Decide list only what the connected workspaces can provide.
- Time, days and window sit in one row at the top: "Weekdays at 7:30, until noon."
- Changes save as you type. Successful saves are silent; a failed save is one Sonner toast.
- A change applies from the next time the ritual is due. A ritual that is due right now keeps the
  steps it started with.
- Turning a ritual off is one switch. Deleting it asks once and keeps its history until you delete
  that too.

### Limits

- At most 7 steps, so a ritual stays under about two minutes. (The current limit is 20.)
- At most 10 rituals turned on at once.
- Two rituals can't be due at the same minute; the editor says so and suggests a time.

## How agents pre-fill a ritual

Pre-fill only happens once an agent is added (Today decision 10). Without one, every ritual works
by hand with the same screens.

### Who pre-fills what

The ritual's owner fills it, following "who owns what" in the workspace agents spec.

| Ritual | Pre-filled by |
| --- | --- |
| Morning check-in, Evening wind-down, your own rituals owned by Today | The coordinator |
| Sunday plan | Tasks agent (what), Calendar agent (when) |
| Payday | Finances agent |
| A ritual you make inside a workspace | That workspace's agent |

### What "pre-fill" means

- **Ask steps** get a suggested answer with a one-line reason. "One thing that would make today
  good?" → "Send the lease renewal (due today, from Mail)." You confirm it with one tap, edit it, or
  clear it. A suggestion never counts as your answer until you confirm it.
- **Show steps** need no agent; they read live data. With an agent, the step gets one line of
  context on top: "Your 2:00 moved to 3:30; you're still clear to leave at 3:05."
- **Decide steps** are where agents do the most. The agent puts its proposals in the stack ahead of
  time, each with a reason, so the ritual opens with the work already done and you only say yes or
  no.

### When it happens

The owner's hourly agent run prepares the next due ritual if it's due within the next hour, and
marks it ready. Today shows "Morning check-in · ready" instead of "· 3 steps". If the agent hasn't
run, the ritual opens anyway with empty answers. A ritual never waits for an agent.

### What an agent may and may not do

- May: read the ritual's steps and past answers (past answers only with the `rituals:read` grant),
  suggest answers, add Decide cards, and draft a new ritual for you to approve.
- May not: answer for you, mark a ritual done or skipped, change a ritual's steps or schedule
  without a yes card, or turn on a notification.
- Every suggestion records which agent made it and why, and shows that on a long press.

## How it looks on each device

The same ritual, the same answers and the same state everywhere. Finishing on one device finishes
it on all of them.

### iPhone

- **Due:** a Live Activity on the Lock Screen and in the Dynamic Island: "Morning check-in · ready ·
  3 steps." Tapping it opens the ritual. It ends when the ritual is done, skipped or over (PR 518).
- **In the app:** a resting card at the top of the owner's screen (Today for morning and evening).
  Tapping it opens a sheet.
- **The sheet:** one step per page, swipe to go on. Ask steps show the suggestion in place with
  Confirm. Decide steps are the same swipe cards used everywhere else. The last step closes the
  sheet with a light haptic and the card collapses to "Done · 7:42".
- **Widgets:** the medium Today widget shows the due ritual row; tapping opens it. No ritual widget
  of its own.

### Mac

- **Due:** one dot on the menu bar item and a "Morning check-in" row at the top of its dropdown.
  No floating window by default.
- **In the app:** the same resting card on Today. Opening it shows all steps as one short list,
  keyboard first: Return confirms a suggestion, Tab moves on, Escape closes and keeps answers.
- **The floating card from PR 509** (a small card in the lower-right corner of the screen) becomes
  an opt-in setting, "Show due rituals on the desktop", off by default. The desktop app redo may
  change this further; this spec only asks that rituals don't need it.

### Web

- A resting card on Today only. It doesn't float over other pages.
- Opening it shows the same list as the Mac. No full-viewport ritual surface and no sky
  background behind it.

### Where the editor lives

Settings > Rituals on all three, plus "Edit" on any ritual's card. Workspace rituals also appear in
that workspace's settings.

## What changes from today's code

| Today | Proposed |
| --- | --- |
| Kind is `morning` or `night`, one each per account | Any number of rituals, each with an owner (`today`, `tasks`, `calendar`, `finances`, `mail`) and an optional `template` key |
| Time + every day, with per-step days | Time + days, or an event trigger (`paycheck_received` first) |
| Steps are questions only | Steps are Ask, Show or Decide |
| Up to 20 steps | Up to 7 steps |
| Explicit Complete button | Done when every required step is answered |
| Snooze still in the API, gone from screens | Snooze removed from the API and the Mac offline queue |
| Streak count and weekly strip | Weekly dots only |
| Full-viewport surface on web, illustrated sky | Card on Today, plain list, no sky |
| Sunday plan card and Finances payday view are built separately | Both become rituals with a Decide step, reusing their existing logic |
| No agent involvement | Owner agent pre-fills; suggestions are stored apart from answers |

What stays: the occurrence model (one occurrence per ritual per local date, snapshot of steps,
expiry at the next boundary), idempotent answer writes, optional steps with "remind me later"
follow-ups, the Mac offline queue, export and delete.

## Data model sketch

Built on the existing tables in `packages/database/src/schema.ts`.

- **`ritual_definitions`:** drop the `morning`/`night` check and the one-per-kind unique index. Add
  `owner` (workspace key), `template` (nullable), `trigger` (`schedule` or `event`), `event_kind`
  (nullable), `window_ends` (`next_ritual`, `end_of_day` or a time). Existing rows become
  `owner = 'today'`, `template = 'morning' | 'evening'`. The stored `night` identifier is renamed
  to `evening` in the same migration (a hard cutover, no alias).
- **Steps** (in the revision snapshot): add `type` (`ask`, `show`, `decide`). Ask keeps today's
  answer kinds. Show and Decide carry a `source` key from a fixed list each workspace publishes,
  such as `tasks.today_top3`, `calendar.next_event`, `finances.left_to_spend`,
  `tasks.week_plan`, `finances.payday_split`.
- **`ritual_suggestions`** (new): occurrence, step, suggested value, reason, agent id, created at,
  and outcome (`confirmed`, `edited`, `cleared`, `expired`). Kept apart from `ritual_responses` so
  a suggestion is never mistaken for an answer.
- **`ritual_actions`:** keep `skip` and `complete`; retire the snooze kinds after one release in
  which they are read but not written.
- Decide cards stay in each workspace's existing decision queue (`/v1/decisions`). The ritual step
  only points at the queue with a filter. That keeps one place for decisions and Undo.

## MCP and agents

New tools in `apps/mcp`, gated by new `rituals:read` and `rituals:suggest` scopes:

- `get_due_rituals`: due and upcoming rituals for the agent's own owner, with steps and sources.
- `suggest_ritual_answer`: one suggestion with a reason for one Ask step.
- `propose_ritual`: drafts a new ritual and puts a yes/no card in front of the person.

Decide steps need no new tool: agents keep using their workspace's existing proposal tools. The
coordinator gets `rituals:suggest` for Today-owned rituals only; each workspace agent gets it for
its own rituals only.

## Privacy

- Answers stay private to the person. Agents see past answers only with `rituals:read`, which is
  off by default and asked for once in agent setup.
- Locked iPhone (Live Activity, widgets) shows the ritual's name and step count only, never
  answers or suggestions (Today decision 13).
- Export and delete keep working as today and include suggestions.

## Build order

1. Generalize the definition: owner, template, any number of rituals, `night` → `evening`, 7-step
   limit, automatic done. Hide snooze from the API.
2. Merge the card work already drafted: web and Mac card (PR 509, adjusted to Today-only on web and
   opt-in floating on Mac), iPhone card and sheet (PR 515), Live Activity (PR 518).
3. New editor and templates on all three, including "Ask, Show or Decide?".
4. Show steps with the first sources from Tasks, Calendar and Finances.
5. Decide steps over the existing decision queue; move the Sunday plan (PR 473) and the payday
   stack onto them.
6. Suggestions table, MCP tools, and pre-fill from the coordinator and workspace agents (after
   PR 525's coordinator lands).
7. Event triggers, starting with "paycheck received".
8. Update `docs/product/master-design.md` (it still describes the full-screen ritual, the 30-second
   hold and streak warnings) and the rituals skill once each step ships.

Calendar and Tasks pieces follow the standing rule: stacked drafts, not merged until Cooper says so.

## Open questions for Cooper

Answer yes or no; each has a recommendation.

1. **Can people make their own rituals, beyond morning and evening?** Recommend **yes**. It's the
   main thing the current model can't do, and the Sunday plan and payday already need it.
2. **Should a ritual have at most 7 steps?** Recommend **yes**. Longer than about two minutes and it
   becomes a chore.
3. **Should Show and Decide steps exist, not just questions?** Recommend **yes**. It's what turns a
   ritual from a form into a briefing with a few decisions.
4. **Should the Sunday plan and payday stack become rituals instead of their own cards?** Recommend
   **yes**. One way to schedule, skip and edit them, and their existing logic moves over unchanged.
5. **Should a ritual finish itself when the last required step is answered, with no Complete
   button?** Recommend **yes**. One less tap, and nothing is lost because answers save as you go.
6. **Should skip be one tap with Undo, with no confirmation dialog?** Recommend **yes**. PR 509 still
   asks "Skip today's ritual?"; Undo is gentler and just as safe.
7. **Should the streak number go, keeping only the 7-day dots?** Recommend **yes**. A number you
   can lose is pressure; dots are just information.
8. **Should snooze be removed from the API too, not just the screens?** Recommend **yes**. Nothing
   offers it, and the code and offline queue keep paying for it.
9. **Should the illustrated sky and weather background go?** Recommend **yes**. It belonged to the
   full-screen takeover and doesn't fit "native calm".
10. **On the Mac, should the floating desktop card be off by default, with the menu bar dot as the
    main signal?** Recommend **yes**. A window that appears by itself is still a small takeover.
11. **On the web, should the ritual card live on Today only, not float over every page?** Recommend
    **yes**. Same reason.
12. **Should an agent's suggestion need one tap to confirm before it counts as your answer?**
    Recommend **yes**. It's still your check-in; the agent saves the typing, not the thinking.
13. **Should agents be able to draft a new ritual from chat, as a yes/no card?** Recommend **yes**.
    "Every Friday ask me for three wins" is the easiest way to make one.
14. **Should agents see past answers only if you allow it in agent setup?** Recommend **yes**.
    Journal-style answers are the most private thing in nohmi.
15. **Should rituals notify only through the morning briefing and the Live Activity, unless you
    turn on a notification for a specific ritual?** Recommend **yes**. Fits Today decision 8 and the
    "offer, never interrupt" rule.

## Tracking

Linear is full, so this spec is the plan of record. Once the questions are answered, the build
order above is split into GitHub Issues on this repository and linked here. Existing Linear work:
NOH-59 (ritual card), NOH-185 (Sunday plan), NOH-271 (Live Activity).
