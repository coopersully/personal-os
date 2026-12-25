# Rituals in any order

Cooper asked on December 24, 2026 for prettier rituals whose steps can be done in any order and let
the person do something, and picked the tiles from the
[mockups](https://claude.ai/artifact/LM9CHZUGDcDMwZ7g1PJKvF). The rules are in the
[rituals spec](../design/redesigns/rituals/spec.md#card-and-opened-ritual-cooper-december-24-2026).

## Work

- [x] Every step is a tile and can be done in any order. Finish here ends early as done.
- [x] The sun rises, or stars light, with how much is done. Still when motion is reduced.
- [x] Steps pick from To-do, sort today, look at tomorrow, rate, write, time, choose, read and decide.
- [x] A step counts only after its change worked. Every change has one toast with Undo.
- [x] Today's card, the ritual editor and the default steps match.
- [x] Migration 0282 upgrades steps that still carry a default's name, keeping their days; 0283 records it as a new revision.
- [x] "Left to spend" says "Until your paycheck arrives" while a paycheck is late, instead of today's date.
- [x] The ritual editor's switches have the right colors in the browser.

## Acceptance

- [x] Focused tests cover order, early finish, every step kind, failures and Undo.
- [x] Looked at in a browser at 320, 390 and 1100 points wide, morning and evening.
- [ ] Checked in the iPhone simulator with large text.
- [ ] API and migration live in production before the iPhone build is installed.

## Not included

- A microphone button. The iPhone keyboard's own dictation works in every written step.
- The older web app in `apps/web` keeps its own ritual screens.
