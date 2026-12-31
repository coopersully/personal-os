# Open decisions widget

Cooper asked on December 31, 2026 for "a widget for the Nohmi app, like on iPhone and stuff, that just
shows open decisions". Contracts: [Pictures, Widgets](../design/pictures.md#widgets) and
[Decisions](../design/decisions.md).

One widget, Decisions, for iPhone and Mac in every size. It says how many decisions wait and shows
the one in front. A tap opens the stack in nohmi that asks it.

## Build

- [x] `GET /v1/decisions/open`: how many decisions wait in each workspace and the one in front of each.
      Every read is the owning workspace's own, with the filters its page applies.
- [x] Counts Mail replies, rules, questions and new senders; Finances paychecks, payday goals, agent
      questions and changes, dropped accounts and charges; Calendar and Tasks times; and Tasks invites,
      agent finds and habit times. One card in nohmi is one here, and what was put off is left out.
- [x] What closes within a day comes first.
- [x] A workspace that couldn't be read says so. "All decided" needs every one of them.
- [x] A locked iPhone and the Lock Screen show counts, never a question.
- [x] On the Mac, a workspace turned off under Widgets in Settings is neither shown nor kept.
- [x] An account with only Finances gets only Finances.

## On purpose

- It answers nothing. Mail's New sender and Finances' Needs you widgets already answer their own
  question in place.
- A private habit is counted and never named.
- Agents can't read this route. They have each workspace's own tools for the same decisions.

## Evidence

- [x] Tests: `open-decisions-service.test.ts`, `glance.integration.test.ts`,
      `entitlements.integration.test.ts` and `OpenDecisionsTests.swift`.
- [x] Rendered on macOS and in an iPhone simulator in each size and looked at: light, tinted, locked,
      out of date and empty.
- [x] Full test suite with coverage on the branch before main was merged in (statements 96.71%, branches
      94.04%). One finance database test timed out under load and passed alone. After the merge: lint,
      type checks and the tests of what changed.
- [ ] Browser acceptance: runs on main after the merge.
- [ ] Both apps built with this widget.
