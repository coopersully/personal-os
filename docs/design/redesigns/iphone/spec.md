# iPhone redesign

- **Status:** Building, started December 2026. Not merged.
- **Branch:** `claude/project-thread-ck9oak`.
- **Shared parts:** [shared.md](../shared.md). This file covers only what is particular to the
  iPhone. Where designs conflict, this redesign wins (Cooper, December 8).

## What the iPhone is for

The phone is where you check in and answer. In a few seconds you should know the state of each
workspace and clear what waits on you, with one thumb. Anything longer happens in chat with the
agent, which is always one tap away.

## Frame

- **Header:** one glass search bar per workspace. The workspace switcher button sits on its left,
  the round avatar on its right.
- **Switcher:** a glass menu of workspaces, each with its icon and one status line
  ([statuses](../shared.md#workspace-statuses)).
- **Account menu:** [shared](../shared.md#account-menu).
- **Floating buttons:** chat at the bottom right on Today and Finances. Add above chat in
  Finances, above the tab bar in Tasks. Mail, Calendar and Views have no floating add.
- **Launch:** the mark zooms from its center into the first page with a short blur. The page then
  loads in with [skeletons and a staggered rise](../shared.md#load-in-and-motion).
- **Tour:** [shared](../shared.md#tour). Step 3 reads "Settings live here".

## Today

- The answer, the date and the weather sit on the sky header.
- A row of glance chips sits under the header: to-do, overdue, events left and unread mail. Each
  chip opens its workspace.
- **Decisions** appear as a [preview](../shared.md#decision-preview-then-open-in-chat) that opens
  agent chat with the decision expanded.
- The rest of Today is the customizable card board.

## Finances

- Four tabs: overview, spending, plan and accounts, plus the chat button as the separate round tab.
- **Needs you:** decision previews on overview. The tab badge counts what waits.
- **Accounts:** Add account connects a bank through Plaid. Manual entry remains only on web,
  where Plaid cannot run.
- **Chat:** an opened decision docks above the composer. Typing folds it into an attachment chip.

## Not yet done

- Mail and Calendar have not been redesigned yet.
- Swipe answers on decision cards have only been checked on Today's stack.
