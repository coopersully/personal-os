# Rituals

> **December 13 revision.** The [current ritual contract](../../../knowledge/workspaces/today-and-rituals.md#rituals)
> limits rituals to morning and evening charts. Keep the step interactions below. Custom rituals,
> Sunday and payday templates and their Live Activity defaults are historical. The coordinator
> prepares Sunday decisions and Finances prepares payday decisions.

- **Status:** Approved, December 9, 2026. Cooper answered every question.
- **Owner:** Cooper
- **Related:** Today decisions (draft PR 502), ritual resting card (draft PR 509), iPhone Today
  (draft PR 515), ritual Live Activity (draft PR 518), Sunday plan (draft PR 473), workspace
  agents (draft PR 525), [rituals skill](../../../../.agents/skills/nohmi-rituals/SKILL.md)

**Shared design rules.** This redo lives with the other UX redos in `docs/design/redesigns/`
(iPhone, desktop, rituals). Common components and style rules, including the decision card, glint
and glass buttons, are in [shared.md](../shared.md) and win over anything here. Where designs
conflict, the iPhone Finances redesign is the source of truth (Cooper, December 8). Desktop ritual
behavior in this spec must stay in line with the desktop redesign in [../desktop/](../desktop/).

This spec plans the rituals redo. It covers what a ritual is for, what one is made of, how the
person makes and changes one, how agents fill one in ahead of time, and how it looks on iPhone,
Mac and the web. It ends with Cooper's answers to the open questions.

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
| Steps | Any number of short steps, done in any order. nohmi suggests keeping it to 7 | See below |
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
   and Undo on every one. "Plan it for Mon 9:00?" "Move $200 to savings?" A Decide step is done when
   the stack is empty or you tap Done. Skipped cards stay where they came from.

### The decision card

Every Decide card is the shared decision card in [shared.md](../shared.md#decision-card) (Cooper,
December 8): glint border in the owning workspace's color, Yes in that color, every answer a toast
with Undo, swipe on iPhone and Y / N / J / K / Escape on the Mac. What rituals add:

- The card docks at the bottom of the screen, above an "Ask about this…" field.
- It shows the item (icon, title, one line of context such as "Due Wed · found in Mail"), the
  question in large type with the suggested value in it ("Plan it for **Mon 9:00**?"), then No and
  Yes. Yes uses the owning workspace's color.
- Under the question sit one or two small edit links that change the suggestion before you say
  yes: **Pick another time** and **Edit task** for the Sunday plan, **Change amount** and
  **Another account** for payday. Pick another time opens the free slots in place, by day, with
  "Or type a time".
- Typing in "Ask about this task" opens a chat with the owning agent. The card folds into an
  attachment chip above the field, as in Finances, so the conversation stays about that item. The
  agent can answer with new options ("Tue 8:30 · Use this"), and choosing one updates the card.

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

## Card and opened ritual (Cooper, December 24, 2026)

Cooper asked for prettier rituals, steps in any order, and steps that let the person do something,
and picked the tiles ([design](https://claude.ai/artifact/LM9CHZUGDcDMwZ7g1PJKvF)). This replaces
the December 22 card and one-step-at-a-time screens in the Expo app.

- **The card** is the last thing in Today's header: one line of clear, blurred glass with a progress
  ring and “4 left, any order”. The landscape behind it is the whole header, with the current weather
  (Cooper, December 30; see [Today](../../pages/today.md)). Tapping anywhere on it opens the ritual.
- **Opened, every step is a tile** on the same landscape, in the ritual's own order. Any tile can be
  done next. A tick happens on its tile, and a second tap takes it back. Over six steps the tiles
  get smaller so they fit one screen.
- **The scene shows progress, not position.** In the morning the sun rises with how much is done.
  In the evening each finished step lights a star, joined to the last.
- **Anything longer opens as a sheet** with the question, one line of why, the answer, and two
  buttons: Back on the left, the main one at the bottom right. Saving returns to the tiles, and a
  finished tile shows its answer. Opening it again starts from that answer.
- **Steps do the work.** The outside change happens first and the step counts only if it worked.
  Each change is one toast with Undo. A change that failed says so above the step’s button.
  - **Check it off** and **Time it.**
  - **Pick from To-do:** up to three, or something new. They become high priority for today.
  - **Sort today's tasks:** done, tomorrow (what happens if nothing is tapped), or dropped.
  - **Look at tomorrow:** a reminder 30 minutes before an event, or a planned task an hour later.
  - **Rate it:** five moons, from Awful to Great.
  - **Write or talk:** keep it here, add it to To-do, or remember it.
  - **Choose one**, enter a time, date or number, **read something**, **decide on something.**
- **Leaving early is fine.** Skip today shows while nothing is done. After that it is Finish here,
  which ends the ritual as done with the rest left undone. The X always leaves it as it is. No step
  is marked optional, because every step can be left out.
- **The end** says “Morning done” with what the day needs next, and any waiting choices above the
  tiles.
- Closing keeps every answer. Nothing opens by itself, and a missed or skipped ritual stays quiet.

## Live Activity (Cooper, December 22, 2026)

One layout for every ritual that has a Live Activity ([design](https://claude.ai/artifact/ENGKjo3wfVk6ecb9jyzJxj)).

- **It says what is left:** the arc, “Morning · 1 of 5”, the current step in large type, and the
  steps after it, on the ritual's dawn or night sky.
- **A check finishes the step in place.** The next step shows at once. If the save fails, the step
  comes back and says so. On a locked iPhone, iOS asks for Face ID first.
- **Steps that need more than a check** show one word instead: Answer, Review or Read. Tapping
  anywhere opens the ritual.
- **Long names** take a second line. A long list drops names before it drops “and 2 more”.
- **Swiped away** means gone for that ritual. A new ritual replaces the last one's “Morning done”.
- **Hidden names:** with “Show ritual steps on lock screen” off it says “4 steps left” and Open.
- **The end:** “Morning done” and how many things still need the person, gone within 15 minutes.
- **Dynamic Island:** sun or moon and “1/5” at rest; the step and its check when held open.
- **No pressure:** no countdown, streak or missed-day words. Past its window it says “Whenever
  you're ready.”

## How a ritual behaves

- **It is offered, never imposed, and it looks special.** A due ritual is not one more row in
  "Needs you". It gets its own card at the top of Today, above Needs you, on the simplified sky:
  owner ("Ritual · Tasks"), name, one line of what's ready ("Your agent lined up 4 tasks with free
  times this week. About 2 minutes."), streak, Skip and Start (the shared
  [ritual card](../shared.md#ritual-card)). The owning workspace shows the same card.
  Rituals due later sit in "Coming up". Nothing opens by itself or covers the screen.
- **Nothing breaks if you ignore it.** When the window ends, the ritual quietly ends as "not done".
  No notification follows up, nothing counts misses, and the next one replaces it. Old rituals
  never pile up.
- **Skip is one tap with Undo.** No confirmation dialog, no hold, no count.
- **Done is automatic, or early.** (The Expo app has no optional steps since December 24; see
  [Finish here](#card-and-opened-ritual-cooper-december-24-2026). The rest describes the older web
  app.) When every step has an answer, the ritual
  is done with no separate button. If required steps are answered but an optional one isn't, the
  ritual stays open and shows a Done button with the existing "Remind me about these later"
  choice, so an optional step is never dropped by accident.
- **Answers save as you go.** Closing halfway keeps what you've answered until the window ends.
- **One notification when it's due, on by default.** Every ritual sends one notification when it
  becomes due, never a follow-up. Each ritual has its own switch to turn it off. The morning
  check-in rides on the morning briefing notification (Today decision 8) instead of sending a
  second one.
- **Live Activity for the big four.** Morning check-in, evening wind-down, Sunday plan and payday
  show as a Live Activity on iPhone by default (Today decision 16). Every other ritual can turn one
  on in its settings; it's off until you do. When a ritual's Live Activity is on, its notification
  is still sent once, then the Live Activity holds the place.
- **Streak, without pressure.** The ritual's card shows its streak number ("12 days"). It never
  warns that a streak will end and never mentions a broken one; a skipped or missed day just resets
  the number quietly. The 7-day dots strip goes away. A ritual's page lists past days and answers.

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
- Changes save as you type. Successful saves are silent; a failed save is one toast.
- A change applies from the next time the ritual is due. A ritual that is due right now keeps the
  steps it started with.
- Turning a ritual off is one switch. Deleting it asks once and keeps its history until you delete
  that too.

### Limits

- No hard step limit beyond today's 20. From the 8th step on, the editor shows one quiet line:
  "Rituals over 7 steps usually take more than two minutes." It never blocks saving.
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

- May: read the ritual's steps and past answers (past answers are on by default and can be turned
  off in agent setup), suggest answers, add Decide cards, and draft a new ritual for you to approve.
- May not: answer for you, mark a ritual done or skipped, change a ritual's steps or schedule
  without a yes card, or change a ritual's notification or Live Activity switches.
- Every suggestion records which agent made it and why, and shows that on a long press.

## How it looks on each device

The same ritual, the same answers and the same state everywhere. Finishing on one device finishes
it on all of them.

### iPhone

- **Due:** a notification, and for the four default rituals (or any you turn it on for) a Live
  Activity on the Lock Screen and in the Dynamic Island: the current step, what comes after it and
  a check button ([design](#live-activity-cooper-december-22-2026)). Tapping either opens the
  ritual. It ends when the ritual is done, skipped or over.
- **In the app:** the ritual card at the top of Today and of the owning workspace. Start opens the
  ritual full height, with Close, the step ("Step 2 of 3"), a progress bar and the streak at the top.
- **Steps:** one step per page. Ask steps show the suggestion in place with Confirm. Decide steps
  use the decision card above, and you can also swipe it right or left. The last step closes the
  sheet with a light haptic and the card collapses to "Done · 7:42".
- **Widgets:** the medium Today widget shows the due ritual row; tapping opens it. No ritual widget
  of its own.

### Mac

- **Due:** one dot on the menu bar item and a "Morning check-in" row at the top of its dropdown.
  No floating window by default.
- **In the app:** the same ritual card on Today and in the owning workspace's sidebar page.
  Opening it shows the steps in the desktop redesign's layout ([../desktop/](../desktop/)),
  keyboard first: Return confirms a suggestion, Y and N answer a decision, J and K move through
  the stack, Escape closes and keeps answers.
- **The floating card from PR 509** (a small card in the lower-right corner of the screen) becomes
  an opt-in setting, "Show due rituals on the desktop", off by default. The desktop app redo may
  change this further; this spec only asks that rituals don't need it.

### Web

- Nothing floats on the web; floating belongs to the desktop app. A due ritual is the ritual card
  at the top of Today at a Glance when it's ready, and a workspace's ritual also shows in that
  workspace (the Sunday plan in Tasks).
- Opening the row shows the same list as the Mac, in place. No full-viewport ritual surface.

### Where the editor lives

Settings > Rituals on all three, plus "Edit" on any ritual's card. Workspace rituals also appear in
that workspace's settings.

## What changes from today's code

| Today | Proposed |
| --- | --- |
| Kind is `morning` or `night`, one each per account | Any number of rituals, each with an owner (`today`, `tasks`, `calendar`, `finances`, `mail`) and an optional `template` key |
| Time + every day, with per-step days | Time + days, or an event trigger (`paycheck_received` first) |
| Steps are questions only | Steps are Ask, Show or Decide |
| Up to 20 steps | Up to 20 steps, with a quiet suggestion past 7 |
| Explicit Complete button | Done by itself when every step is answered; Done button only when optional steps are left |
| Snooze still in the API, gone from screens | Snooze removed from the API and the Mac offline queue |
| Streak count and weekly strip | Streak count only, with no warnings |
| Full-viewport surface on web, illustrated sky | Row in Today at a Glance on web; sky simplified to the iPhone version |
| Sunday plan card and Finances payday view are built separately | Both become rituals with a Decide step, reusing their existing logic |
| No agent involvement | Owner agent pre-fills; suggestions are stored apart from answers |

What stays: the occurrence model (one occurrence per ritual per local date, snapshot of steps,
expiry at the next boundary), idempotent answer writes, optional steps with "remind me later"
follow-ups, the Mac offline queue, export and delete.

## Data model sketch

Built on the existing tables in `packages/database/src/schema.ts`.

- **`ritual_definitions`:** add `notify` (default true) and `live_activity` (default true for the
  morning, evening, Sunday plan and payday templates, false otherwise). Drop the `morning`/`night` check and the one-per-kind unique index. Add
  `owner` (workspace key), `template` (nullable), `trigger` (`schedule` or `event`), `event_kind`
  (nullable), `window_ends` (`next_ritual`, `end_of_day` or a time). Existing rows become
  `owner = 'today'`, `template = 'morning' | 'evening'`. The stored `night` identifier is renamed
  to `evening` in the same migration (a hard cutover, no alias).
- **Sky:** keep the shared sky (`resolveRitualSky`) but render it everywhere the way the iPhone
  briefing does (`sky-presentation.ts`): a two-color gradient with light haze, no sun or moon disks,
  particles or dithering. Since December 30 Today's header in the Expo app draws the sun or moon and the
  weather on it.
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

- Answers stay private to the person and their agents. Agents can read past answers by default
  (`rituals:read` is granted with the agent); agent setup and agent settings have one switch,
  "Let agents read my ritual answers", to turn it off.
- The ritual Live Activity names its steps on a locked iPhone unless the person turns off "Show
  ritual steps on lock screen" (Cooper, December 22, 2026). Widgets keep to counts (Today decision
  13). Neither ever shows answers or suggestions.
- Export and delete keep working as today and include suggestions.

## Build order

1. Generalize the definition: owner, template, any number of rituals, `night` → `evening`, the
   7-step suggestion, automatic done (held back when optional steps are open). Remove snooze from
   the API, keep the streak, drop the 7-day strip, simplify the sky.
2. Merge the card work already drafted: web and Mac card (PR 509, adjusted to a Today at a Glance
   row on web and opt-in floating on Mac), iPhone card and sheet (PR 515), Live Activity (PR 518).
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

## Decisions (Cooper, December 8)

| # | Question | Answer |
| --- | --- | --- |
| 1 | Can people make their own rituals? | **Yes** |
| 2 | Cap rituals at 7 steps? | **No cap.** Show a suggestion from the 8th step; any number is allowed |
| 3 | Show and Decide steps, not just questions? | **Yes** |
| 4 | Sunday plan and payday become rituals? | **Yes** (December 9). Each gets the ritual card, steps, streak, Live Activity and editing; Decide uses the shared decision card. Mockup: [Sunday plan and payday as rituals](https://claude.ai/artifact/CCwyYojUERb7vzFX4L9Sco) |
| 5 | Ritual finishes itself after the last step? | **Yes, unless an optional step is unanswered.** Then it waits for Done so optional steps aren't skipped by accident |
| 6 | Skip is one tap with Undo, no dialog? | **Yes** |
| 7 | Drop the streak number, keep 7-day dots? | **No.** Keep the streak number (no warnings); the dots go |
| 8 | Remove snooze from the API too? | **Yes** |
| 9 | Remove the sky background? | **No, simplify it** to match the iPhone app |
| 10 | Mac floating card off by default, menu bar dot as the signal? | **Yes** |
| 11 | Web card on Today only? | **No floating on the web at all.** A due ritual is a row in Today at a Glance, or in the workspace that owns it |
| 12 | A suggestion needs one tap to count as your answer? | **Yes** |
| 13 | Agents can draft a ritual from chat as a yes/no card? | **Yes** |
| 14 | Agents see past answers only if you allow it? | **On by default**, with a switch to turn it off |
| 15 | Notify only via the morning briefing and Live Activity unless turned on per ritual? | **Changed.** Every ritual notifies by default, with a switch per ritual. Live Activity is on by default only for morning, evening, Sunday plan and payday; others can turn it on |

Answer 7 keeps the streak. The brand kit (`docs/design/brand-kit.md`, "No hooks") used to ban
streaks outright. It now allows a quiet streak number and still bans streak warnings.

## Tracking

Linear is full, so this spec is the plan of record. Once the questions are answered, the build
order above is split into GitHub Issues on this repository and linked here. Existing Linear work:
NOH-59 (ritual card), NOH-185 (Sunday plan), NOH-271 (Live Activity).
