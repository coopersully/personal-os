# Notes for power users

Outcome: Notes is as quick as Notion or Obsidian for someone who lives in it, and beautiful for everyone.
The order was chosen on December 31, 2026: each step merges as it is ready. The first design is in the
[spec](../specs/notes-workspace.md), and its delivery in [Notes workspace](notes-workspace.md).

## Steps

- [x] **1. Polish.** The page's look, the tree of pages, and Notes opening on the last page.
- [ ] **2. Speed.** ⌘K for pages and commands, linking with `[[` and `@`, today's page, templates, find in
      page, and one sheet of shortcuts.
- [ ] **3. A new editor on the Mac and in a browser.** Formatting shows as it is typed, selection crosses
      lines, and lines have a handle to drag and turn into something else. It starts with a trial: open, edit
      and save a page of 2,000 lines without changing a word nobody touched. If the trial fails, the present
      editor is improved instead. iPhone keeps its own editor and shows formatting as it is typed.
- [ ] **4. Connections.** What links here with the sentence around it, mentions without a link, previews, an
      outline, two pages side by side, and a small map one link away.
- [ ] **5. Collections.** Search, filters, saved views, editing in the table, dragging on the board, a shelf
      and a calendar, and a view inside a page. On iPhone the table's first column stays in place too.
- [ ] **6. What the first plan left.** Images and covers, import from Notion, nightly upkeep, and Notes in
      Today and in the search that covers every workspace.

## Step 1: what changed

- A page's icon stands above a 42 point title, or 36 on a phone. Text is 17 on 27, 720 wide at most.
- Quotes, records, tables and lists of pages lost their boxes. A thin line parts rows.
- Recent opens on the page written last with **Open**, then pages under Today, Yesterday and so on, in two
  columns where there is room. An empty Notes says how to begin.
- `GET /v1/notes/pages?view=folded` leaves out a collection's own pages and puts the collection where its
  newest page would be. `search_notes` takes the same view.
- The sidebar holds Recent, Pinned, Pages as a tree, Collections and Trash.
- A page icon is one emoji or the name of a nohmi icon. The server turns a word like “book” into its icon and
  refuses anything else with the names it takes.
- A page begun on this device and closed without a title or a word goes to Trash, unless the person chose
  something for it: a place, a look, a pin or privacy. Pages that were there before are left alone.
- An independent review on December 31, 2026 found ten things. Nine are fixed. The tenth is kept: Notes shows
  its sky while it loads, as every picture page does, also to someone with no pages yet.
- Folded sections and the last line are kept on this device.
- A note opened from a sheet on iPhone no longer has an empty strip above it.

## Decisions

- Left out: plugins and themes, a map of every page, tags, formulas, a canvas without edges, and fonts for
  each page. They add upkeep without helping someone find or finish a thought.
- One adopted editor, not a second app. Pages stay stored as they are now, so the iPhone and agents read the
  same blocks.
- Today's page is hidden from agents unless the person turns that on.

## What can still fail after green tests

- The strip above a note opened from a sheet can only be seen on an iPhone.
- A table's first column stays in place in a browser only, until step 5.

## Evidence

- `apps/api/src/notes/notes.integration.test.ts`: the folded view against a real database.
- `packages/domain/src/notes/notes.test.ts`: which icons a page takes.
- `apps/mobile/src/features/notes/`: the opening page, days and columns, the tree, folds and places kept on
  the device, and pages left empty.
- Looked at in a browser on December 31, 2026, at 1280 and 390 wide, light and dark, with made-up pages.
