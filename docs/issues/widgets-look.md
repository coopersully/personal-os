# Widgets that answer at a glance

Cooper asked on December 25, 2026 for widgets that are more beautiful, easier to understand at a
glance and match the drawings on the app's pages, then approved the
[mockups](https://claude.ai/artifact/5aTm8rnu96bY4JTNnX179E) with "Build all of them". Contract:
[Pictures, Widgets](../design/pictures.md#widgets). The widgets themselves shipped earlier:
[Finances](finance-widgets-siri.md) and [Mail](../engineering/issues/2026-12-09-mail-widgets-siri.md).

## Build

- [x] The Finances glance sends the bills due by payday, one amount for each day, so the hill is real.
- [x] The iPhone checklist counts what was finished today. When that can't be read, the arch holds only
      what is left.
- [x] One set of drawings and words for iPhone and Mac, in Foundation-only Swift with tests.
- [x] Finances: Am I okay, Left to spend, Next bill, Goal and Needs you.
- [x] Mail: Needs you, New sender and Waiting on.
- [x] Calendar, Today and Tasks.
- [x] Lock Screen drawings, and new circles for Today, Tasks and Goal.
- [x] Every check-off, Yes, No, Undo and Join still works, bound to the same session as before.

## Changed on purpose

- Small widgets are one tap target on iOS, so Mail's small ones now open the conversation they show.
- Join is on the medium Calendar widget only, for the same reason.
- Today answers a decision as a card when it comes first, and one at a time otherwise.
- The Mac Tasks widget shows no finished stones: its snapshot holds only open items.
- Today's sentence is not on the Mac, because it can name a person or a bill that the Mac widget's
  workspace choices leave out. The Mac builds its own from the workspaces chosen.

## Evidence

- [x] Swift tests: `WidgetStoryTests`, `TodayChecklistRequestTests`, `TodayGlanceWidgetTests`.
- [x] API and domain tests for the bills until payday.
- [x] Each widget rendered on macOS and in an iPhone simulator in every state, and looked at.
- [ ] [PR 814](https://github.com/coopersully/personal-os/pull/814) merged with the Mac and iPhone widget checks green.
- [ ] On an iPhone after the next app build: place each widget, tint the Home Screen, lock it, and
      check off, answer and undo.
