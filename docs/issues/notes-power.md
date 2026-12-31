# Notes for power users

Outcome: Notes is as quick as Notion or Obsidian for someone who lives in it, and beautiful for everyone.
The order was chosen on December 31, 2026: each step merges as it is ready. The first design is in the
[spec](../specs/notes-workspace.md), and its delivery in [Notes workspace](notes-workspace.md).

## Steps

- [x] **1. Polish.** The page's look, the tree of pages, and Notes opening on the last page.
- [x] **2. Speed.** ⌘K for pages and commands, linking with `[[` and `@`, today's page, templates, find in
      page, and one sheet of shortcuts.
- [x] **3. A new editor on the Mac and in a browser.** Formatting shows as it is typed, selection crosses
      lines, and lines have a handle to drag and turn into something else. It starts with a trial: open, edit
      and save a page of 2,000 lines without changing a word nobody touched. If the trial fails, the present
      editor is improved instead. iPhone keeps its own editor and shows formatting as it is typed.
- [x] **4. Connections.** What links here with the sentence around it, mentions without a link, previews, an
      outline, two pages side by side, and a small map one link away.
- [x] **5. Collections.** Search, filters, saved views, editing in the table, dragging on the board, a shelf
      and a calendar, and a view inside a page. On iPhone the table's first column stays in place too.
- [x] **6. What the first plan left.** Images and covers, import from Notion, nightly upkeep, and Notes in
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

## Step 2: what changed

- ⌘K opens one box: the pages opened last, every page by name, and everything that can be done here,
  with the open page’s own menu. A name nobody used yet begins that page. `>` shows commands only.
- `[[` offers pages and `@` offers anything in nohmi, in the list `/` uses, on iPhone too. What is chosen
  becomes a link in the line. `[[` with a new name makes the page, hidden from agents if this one is.
- `/notes/page?day=2026-12-31` is the page for a day. It starts with that day’s events and the tasks due
  then, and is made by the first word written on it. Its id comes from the person and the day, so two
  devices begin one page. Only the person can begin or ask for a day. Pages for days stay out of the tree.
- A template is an ordinary page with **Use as template** on. It is listed under Templates only. A new empty
  page offers the templates of its collection, or else those outside one. Any page can be duplicated.
- ⌘F finds words on the page, ⌘/ lists every shortcut, ⌘N and ⌘D open a new page and today’s. A browser
  keeps ⌘N and ⌘T to itself, so there both run from ⌘K or a menu. The Mac app gets them all.
- An address pasted over selected words links them.
- An independent review found seventeen things, the worst that two devices beginning one day kept only the
  second one’s words. All are fixed. One part is kept: find looks through what the page shows, so not the
  title or a folded section.
- Migration `0302` adds `day` and `template` to `note_pages`.

## Step 3: what changed

- On the Mac and in a browser a page is one text. Formatting shows as it is typed, a selection crosses lines,
  and pasting keeps bold, links, lists and headings. The trial passed on December 31, 2026: on a page of
  2,000 lines only the edited line changed in what was saved.
- Every line has a grip. Dragging moves it with what it holds, and a press opens its menu with **Turn into**.
- Escape selects the line, and Shift with an arrow selects more. ⌥↑ and ⌥↓ move lines, ⌘⇧D duplicates,
  ⌘⌥0 to 9 turn a line into something else, and ⌘U, ⌘⇧S and ⌘⇧H underline, strike and highlight.
- `writeInline` in `packages/domain/src/notes/` writes styled words as Markdown and reads them back.
- The iPhone editor lost what only a browser used.
- An independent review found seventeen things, the worst that an edit from another device was undone when it
  came while a word was being composed, that selected lines could not be deleted, and that an address before a
  bracket gained a character. All are fixed but one, which is kept: a line past 20,000 characters is not cut,
  the page says why it can't be saved and keeps the words.
- [ ] iPhone shows formatting as it is typed. It has to be watched on an iPhone, so it comes by itself.

## Step 4: what changed

- Under a page, **Linked here** gives each page that links to it with the sentence around the link.
  **Mentioned, not linked** gives the pages that write its title in plain words, and one press makes the words
  a link, with Undo. A title of one or two letters is too common to look for.
- **Map** draws the page and at most eight pages one link away, or six on a phone. It shows from three pages up; with fewer, the
  lists already say it.
- `GET /v1/notes/pages/:id/connections` gives all three. `list_notes_about` tells agents the same.
- On the Mac and in a browser:
  - Two pages stand side by side in a window at least 1,100 wide. ⌘ and a click on a link or a page opens it
    beside, and so does ⌥↩ in ⌘K. The second page is in the address, as `beside`, so a reload keeps it. What
    is opened from a page opens in its half, and what is opened from the sidebar in the first.
  - The headings stand in the margin where a page leaves room for them, from three headings up.
  - Resting the pointer on a link to a page shows how that page begins.
- An independent review found fifteen things, the worst that a deleted page could not be closed when it stood
  beside another, and that Move to Trash there left both. Fourteen are fixed. One is kept: Back leaves both
  pages and does not step through what was open in the second half.
- [ ] iPhone has no room for a margin. Its outline comes with the formatting there.

## Step 5: what changed

- A collection keeps several views under tabs. Each is a list, a table, a board, a shelf or a calendar with
  its own order and filters, and can have a name.
- Values are changed in the table where they stand, and pressing a column’s name sorts by it. The names stay
  in place on iPhone too.
- A card is dragged between columns with a mouse. On a touch screen it moves with its menu, because a finger
  scrolls there.
- A page can show a collection’s pages in one of its views. Its line’s menu has **Show its pages**.
- Nothing new in the database: the views are in the collection’s `view`, which is JSON.
- A hundred pages are drawn at a time, and fifty in a column of a board.
- An independent review found eighteen things, the worst that two quick changes to the views could undo each
  other, and that Find said there was nothing before it had looked. All are fixed. Removing a view can be
  undone, and a value changed in the table or on the board shows at once.

## Step 6: what changed

- Pictures can be pasted, dropped or chosen, on iPhone too, and a page can have a cover. They are made smaller
  on the device before they are sent.
- **Import** brings in a Notion export or a folder of Markdown, with links, collections and pictures. It is on
  the Mac and in a browser.
- Notes are in the search that covers every workspace.
- A Notes agent tidies pages at night. The [spec](../specs/notes-workspace.md#upkeep) has its rules.
- Today has the agent's questions, the day's page and pages about today's events and tasks.
- Migrations `0303` (pictures) and `0304` (`note_upkeep`) only add.
- An independent review found twenty-three things. The worst were that combining two pages could stop halfway,
  and could copy a page hidden from agents since into one they read. A tidying change now happens whole or
  not at all, and what is asked is checked again when the person answers. All but these are settled:
  - Undoing a merge brings the other page back as it was. Links to it on pages changed since keep leading to
    the page that was kept.
  - The iPhone app still declares the camera, although only the photo library is used: the picture library
    it uses refers to the camera, and Apple can refuse an upload without that sentence.
  - A page over the size limit comes in with its title alone, and the import says so.
- A second independent review, of those fixes and the iPhone part, found eleven smaller things, most of them
  rare cases in Import and Undo. All are fixed. Undoing one of two links made in a page leaves the other, and
  deleting a page for good also deletes what the agent kept of its words.
- [ ] Turned on once in a real Claude, which only the person's own account can show.

## iPhone: formatting as you type

- The line being written shows bold, italics, code and links as they will look. The marks stay, in a lighter
  ink, because the field holds the page's own Markdown.
- A page with three headings or more has **Contents** in its menu, where there is no room for them beside it.
- [ ] Both watched in an iPhone simulator, with fast typing, autocorrect and undo.

## Decisions

- ProseMirror directly, not Tiptap. Tiptap adds its own extension system on top, and everything here needs
  the layer below it.

- Left out: plugins and themes, a map of every page, tags, formulas, a canvas without edges, and fonts for
  each page. They add upkeep without helping someone find or finish a thought.
- One adopted editor, not a second app. Pages stay stored as they are now, so the iPhone and agents read the
  same blocks.
- Today's page is hidden from agents unless the person turns that on.

- A day’s page follows the last one: once the person shows one to agents, the next starts shown.
- A copy keeps a page’s words, look and fields, not the pages inside it.

## Going back to an older release

A release from before step 5 can’t read a collection whose first view is a shelf or a calendar, and fails to
open its page. Nothing is lost. Before going back that far, turn those views into lists:

```sql
update note_pages set view = jsonb_set(view, '{layout}', '"list"')
where view->>'layout' in ('shelf', 'calendar');
```

A release from before step 6 doesn’t know pictures either. A page with one can’t be opened there, and opens
again after the update. `select id, title from note_pages where blocks @> '[{"type": "image"}]'` lists them.

The other views stay in `tabs` until someone changes that collection’s view on the older release. An installed app from before step 5 has the
same limit until it updates.

## What can still fail after green tests

- Whether the Mac app’s window passes on ⌘N and ⌘T can only be seen in the Mac app.
- The strip above a note opened from a sheet can only be seen on an iPhone.
- The table scrolling under a finger, and its keyboard, can only be judged on an iPhone.

## Evidence

- `apps/api/src/notes/notes.integration.test.ts`: the folded view against a real database.
- `packages/domain/src/notes/notes.test.ts`: which icons a page takes.
- `apps/mobile/src/features/notes/`: the opening page, days and columns, the tree, folds and places kept on
  the device, and pages left empty.
- `apps/mobile/src/features/notes/speed.test.tsx` and `speed-logic.test.ts`: ⌘K, the keys, find, days,
  templates and links. The integration test covers copies, templates and days, and what agents may not do.
- `apps/mobile/src/features/notes/rich/*.test.ts` and `packages/domain/src/notes/write-inline.test.ts`: lines
  nobody touched stay the same, and typing, keys, whole lines, copying and links.
- `packages/domain/src/notes/places.test.ts`: the sentence around a link, and mentions. The screens tests cover
  linking one, with Undo and with an edit in between, and `speed.test.tsx` two pages side by side.
- `packages/domain/src/notes/views.test.ts`: every filter, and what an older app keeps. `view-logic.test.ts`
  and `board-drag.web.test.tsx` beside the screens: tabs, months, and dragging.
- `e2e/notes.spec.ts`: the same in a real browser, saved and opened again.
- Looked at in a browser on December 31, 2026, at 1280 and 390 wide, light and dark, with made-up pages.
