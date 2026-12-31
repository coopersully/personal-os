# Notes workspace

Outcome: a fifth workspace for what a person thinks. Pages are made of blocks, need no structure, and
can show real records from every other workspace. The design and its reasons are in the
[spec](../specs/notes-workspace.md).

## Done

- [x] **Storage and API**: pages, links and versions (migration `0295`, adds tables only), saves by
      revision, search, Trash, history, and records read live from their own workspace.
- [x] **Markdown, HTML, CSS, JavaScript and TypeScript**: Markdown and HTML in and out, code with colors,
      and Run in an isolated frame.
- [x] **Agents**: six tools behind `notes:read` and `notes:write`. Private pages do not exist for them.
- [x] **App**: one block editor on iPhone, web and Mac, collections as a list, table or board, history,
      Trash, a sidebar and three pages in the dock.
- [x] **Links**: events, tasks, projects, goals and email show the pages about them, with **Add note**.
- [x] **No lost words**: unsent words stay on the device across closing the app, and edits from two
      devices join.

- [x] **Independent review** (December 25, 2026): two reviewers, 13 larger findings, all fixed with tests.
      They were words lost by Undo and by a failed re-read, one person's offline page reaching the next
      account, pages shown along with the one around them, activity entries for private pages, slow HTML,
      and keys, menus and fields in the editor.

## Remaining

- [ ] Build the iPhone app again. `react-native-webview` is a new native part, so an older build can't open
      Notes from a web update.
- [ ] Look at the editor on a real iPhone: the keyboard, the bar above it, and Run.
- [x] On iPhone, a note opened from a task had an empty strip above its header. A workspace page shown inside
      a sheet now measures its own edges (`(workspaces)/_layout.tsx`). To be looked at on a real iPhone.
- [ ] Nightly upkeep: title, link and fill fields with Undo, and ask before merging pages.
- [ ] Notion import, images, Notes in Today and in the search that covers every workspace.

The redesign for power users, which also takes the last two items above, is tracked in
[Notes for power users](notes-power.md).

## Decisions

- One row per page with its blocks inside, not one row per block. The spec compares them.
- An account that shares only some workspaces has no Notes, because a page can point anywhere.
- The Mac app's security policy stays closed. Code with scripts opens in the browser from there.

## What can still fail after green tests

- A web view on a phone the tests never ran on. Run is the only thing that uses it.
- Running code can move its own frame to another address before it is stopped, which could carry out what
  that code already holds. It never holds anything of nohmi's: no page, cookie, storage or session.

## Evidence

- `packages/domain/src/notes/notes.test.ts`: Markdown and HTML round trips, merges and edits by block id.
- `apps/api/src/notes/notes.integration.test.ts`: owners, private pages, conflicts, history, records and
  account limits against a real database.
- `apps/mobile/src/features/notes/*.test.*`: the editor's keys and menus, every screen against a server
  that behaves like the API, saving, offline, and both platforms' own parts.
- Used in a browser on December 25, 2026 at phone and desktop sizes, light and dark: writing with Markdown
  marks, `/`, tables, running HTML with a script, records, collections, history, Trash, two windows on one
  page, and writing offline.
- Used in an iPhone 17 Pro simulator on December 25, 2026, in a Release build of `e6038332`: every workspace
  draws, and writing, `/`, Run, the keyboard bar, Markdown, collections, a note from a task, Trash with Undo
  and reopening the app all work.
