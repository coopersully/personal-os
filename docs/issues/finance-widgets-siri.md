# Finances widgets and Siri

Answer "Am I okay?" on the iPhone and Mac without opening Finances. The plan and its ten approved
answers date from December 7, 2026. Contract:
[Glance](../product/finance-workspace-plan.md#f8--glance-am-i-okay). Mail's widgets and Siri shipped
earlier: [checklist](../engineering/issues/2026-12-09-mail-widgets-siri.md).

## Glance on iPhone and Siri

Merged in [PR 738](https://github.com/coopersully/personal-os/pull/738).

- [x] iPhone: Am I okay? (Home and Lock Screen), Left to spend, Next bill (Home and Lock Screen) and
      Goal, in the one shared widget target.
- [x] Mac: Next bill and Goal beside the two existing widgets, from one shared layout.
- [x] Two App Shortcuts: "Am I okay?", which also answers "How much do I have left?", and "Can I
      afford this?". Nine of Apple's ten are used.
- [x] Plain Shortcuts actions for next bill, payday, goal, category and question count.
- [x] Verdict only on a locked iPhone, with "Show amounts when locked" off by default.
- [x] Reads, saved answers and queued entries are bound to the signed-in session.
- [x] The glance sends the planning time zone.

## Needs you

[PR 739](https://github.com/coopersully/personal-os/pull/739).

- [x] `GET /v1/finances/glance/needs-you` and the agent tool `get_finance_needs_you` return the first
      open category question, skipping one put off for today or waiting on a note.
- [x] "Finances needs you" on iPhone and Mac: Yes, No and Undo on the widget, bound to the question and
      session it was drawn for. Anything that needs more than a yes or no opens nohmi.

## Evidence

- [x] Swift tests for session switches, locked reads, sharing, spoken answers and prices
      (`FinanceGlanceSessionTests`), run on Linux and on macOS in CI.
- [x] The macOS CI job compiles the Mac widgets and type-checks the iPhone extension and the app's
      Siri intents.
- [x] Swift tests for answers, lost responses, changed questions and Undo (`FinanceQuestionTests`), and
      an API test that the widget asks the app's first question.
- [ ] On an iPhone: place each widget, lock it, change the amounts setting, sign out and switch
      accounts, answer and undo a question, and speak the three phrases. Needs a new native build.

## Later

- A push that redraws widgets when the verdict changes.
- A settings screen for the four Left to spend categories.
- "I just spent $40 at Target", a combined large widget, a Control Center control, a tight-day Live
  Activity and a Mac menu bar item.
