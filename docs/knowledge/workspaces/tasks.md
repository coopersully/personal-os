# Tasks

The engineering charter is [docs/product/tasks-workspace-charter.md](../../product/tasks-workspace-charter.md).
The goals fold-in record is
[docs/engineering/issues/2026-12-09-tasks-goals-fold-in.md](../../engineering/issues/2026-12-09-tasks-goals-fold-in.md).

## Purpose

Tasks answers **"what should I do today, and is anything slipping?"** (Dec 6). Since Dec 14 it is
the actions workspace: what you are doing, what you need to do, and the habits and goals behind
them. The name stays "Tasks".

## Current design (Dec 14, supersedes earlier designs)

Four views:

1. **Today:** tasks due or scheduled today, plus the morning and evening chart.
2. **Lists and Projects:** everything you need to do.
3. **Habits:** things you want to repeat, each with a target and this week's progress ("2 of 3").
   Logged from the chart, the Habits view, or agent evidence (a "Gym" event that happened).
   Finishing the morning chart counts toward a "Morning routine" habit.
4. **Goals:** what you're working toward, with the projects, tasks and habits behind it. One Goal
   record; money goals also show in Finances.

Rules:

- A reminder is a time with an alert on a task (Dec 6 and Dec 14).
- Slipping alerts work without an agent: at most one decision per habit per week with a suggested
  fix ("Walked once this week, target 3. Add a walk Thursday at 6?"). Never shames, never warns
  about streaks, never follows up.
- The morning and evening charts are edited under Tasks.
- No separate Tracking area.

## Earlier decisions still in force

- Dec 6 ("yes to all"): one-time Apple Reminders import on first open; quiet rollover with no red
  overdue, but missed deadlines still show late; the daily checklist works by hand with no agent;
  the agent proposes tasks found in Mail as cards only; reuse Mail's single interrupt setting; no
  to a stale task moves it to Someday, not Trash; no voice capture in v1.
- Dec 7: Tasks widgets and Siri, all eleven as recommended: checklist widget first; slipping as
  one line; lock screen hides titles; a new-task control; two spoken phrases ("what's left today",
  "complete"); one-question voice add; complete without confirmation; Mac menu bar after iPhone;
  week-plan widget after Sunday planning; no Live Activity and no Apple Watch in v1.
- Dec 8: the Tasks agent may close a task itself when evidence shows it is done, with Undo.

## Superseded

- Dec 6: Sunday plan capped at about 7 cards and half the free time, owned by Tasks. Since Dec 13
  the Sunday plan is a coordinator job; the cap still applies.
- Dec 7: "goals, motives and routines fold into Tasks". Replaced by the Dec 14 four-view design;
  "routine" is retired.

## Built

- Inbox, Lists, Projects and Tasks; due and scheduled dates kept separate.
- Mac checklist widget (499), iPhone checklist widget (508), goals fold-in docs (501), Tasks agent
  (641), Friends and shared projects (554).
- "Plan your week": the Sunday plan by hand or prepared by the coordinator
  ([checklist](../../issues/pr-week-plan.md)).

- Habits view (December 22): weekly targets, one-tap logging with Undo, and at most one suggested
  free time per habit and week. A habit in minutes can be timed; stopping asks before it logs. Lists, Projects and Browse now share one page.
- Goals view (December 22): goals with an optional measure, linked to projects, habits, tasks,
  motives, a parent goal and Finance goals. Money amounts stay in Finances.
- Project templates (December 22): save a Project, preview its dates and make a new one with Undo.
  Lists cannot be saved yet, and a repeating task is copied without its repeat.

## December 18 defaults

Capture immediately with editable date interpretations. Copy reminders once and re-import
deliberately. Organize and deduplicate reversibly, close only with proof and ask before a
deadline change or cancellation. Resolve shared Project succession or archive before deletion.

Propose habits and goals from repeated evidence or a stated priority. Ask before creating
them or changing targets. Record reliable observations with evidence and Undo. A chart
pre-fill still waits for the person. Keep sensitive entries private by default. Show
weekly reviews with monthly and quarterly perspectives.

## Still open

- Draft PRs 466 (onboarding) and 470 (checklist on Today) are still open and
  need rebasing onto the agents spec and the Dec 13 to 14 decisions.
- The iPhone checklist widget has not been built in a simulator or on a device since merging.
- Not built: lock screen widgets, Siri phrases, new-task control, week-plan widget.
