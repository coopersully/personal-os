# Notes workspace

**Built, waiting for release**

Cooper approved the direction and the mockups on December 25, 2026, and asked for Markdown, HTML,
CSS and JavaScript/TypeScript support, a second look at storage, and then the build. This page is
the one plan. It replaces the technical part of the earlier research doc.

## The problem

nohmi holds what a person has to do, where they have to be, what they were sent and what they
spend. It has no place for what they think. Meeting notes, plans, lists and half-formed ideas live
in another app that knows nothing about the task, event, email or project they are about.

Notes is a page you can shape into anything, and any line of it can be a real record from another
workspace.

**The core rule: a page owns its words and points at everything else.** A task on a page is the
task, not a copy. Notes is what you wrote. Memory is what nohmi believes about you.

## User stories

1. I open Notes, press +, and type. No title, folder or template is asked for first.
2. I type `## `, `- `, `[] `, `> ` or ` ``` ` and the line becomes that kind of block. `/` lists the
   rest.
3. I paste Markdown or a web page and get blocks. I copy a page out as Markdown or HTML and nothing
   I wrote is lost.
4. I keep HTML, CSS, JavaScript or TypeScript in a page, read it with its colors, and press Run to
   see it work.
5. I put a task, project, goal, event, email, account or another page on a page. It shows the
   record as it is now, and opens it.
6. From an event, task, project, goal or email I add a note, and later find every page about it.
7. I turn a set of pages into a collection with fields and see it as a list, a table or a board.
8. My agent reads and writes pages in Markdown. I see what it changed and can put it back. It never
   sees a page I marked private.
9. I edit on my phone what I left open on my Mac, and neither side loses words.

## What ships first

Everything in the stories above: pages inside pages, blocks, the editor on iPhone, web and Mac,
Markdown and HTML in and out, code, records on a page, collections, search, Trash, page history,
private pages, and tools for agents.

## Upkeep

A Notes agent, turned on from the Agents page, tidies once a night. The server holds every rule, whatever
the agent sends (`apps/api/src/notes/upkeep.ts`):

- **By itself, each with Undo:** names a page that has no title, links the first place a page writes another
  one's title, and fills an empty field from what the page says.
- **Only after a yes:** puts pages in one page, or combines two. At most three questions a day. A no is kept
  and never asked again.
- It never adds, changes or removes a word. Combining keeps both texts and moves the second page to Trash.
- Private pages, templates and Trash are out of its reach. Tidying does not move a page in Recent.
- It has no channel. It asks in the Decisions stack in Notes and on Today, and what it did is one folded line
  at the end of Recent.

## Pictures and import

- A picture is kept in `note_files` and shown by its id. It goes for good once no page, kept version or
  cover names it. Agents see that a picture is there, not what is in it.
- **Import** on the Mac and in a browser reads a Notion export or a folder of Markdown, as Obsidian keeps it:
  pages inside pages, links between them, tables as collections, and pictures. Files are read on the
  device. Everything goes under one new page, so moving that page to Trash takes the import back.

## In the rest of nohmi

- The search that covers every workspace finds pages. Private ones only for the person.
- Today shows the day's page to someone who wrote one in the last two weeks, and up to three pages about
  today's events and tasks. With neither there is nothing.

## What waits

- Sharing pages, comments and two people typing at once.
- Formulas, and collections that look things up in each other.

## Storage

### Decision: one row per page, blocks inside it

The research doc proposed one row per block, as Notion does. Checked against how nohmi works, one
row per page is better:

| Question | One row per block | One row per page (chosen) |
| --- | --- | --- |
| Save while typing | Many rows, order keys and deletes in one transaction | One row, one revision number |
| Open a page | Read and reassemble a tree | Read one row |
| Two devices edit | A lock or a merge per block, plus a merge of the order | One merge by block id, in shared code |
| Undo and history | Rebuild an old tree from events | Keep the old page |
| Point at one block | Block id | Block id, which lives in the page |
| Export | Assemble | Already in order |

Notion needs a row per block because it shares single blocks between pages and people. nohmi has
one owner per page and points at records instead of sharing blocks.

### Tables

- `note_pages`: `id`, `user_id`, `parent_id`, `kind` (`page` or `collection`), `title`, `icon`,
  `color`, `private`, `hidden`, `pinned_at`, `blocks` (JSON, in order), `fields` and `view` for a collection,
  `properties` for a page inside one, `search_text`, `revision`, `edited_by` (`user` or `agent`),
  `trashed_at`, `created_at`, `updated_at`. The parent must belong to the same person, and the
  database enforces it.
- `note_links`: which records and pages a page points at, by kind and id. Rebuilt in the same
  transaction as each save. It answers “which pages are about this”. It holds no record text.
- `note_versions`: the page before a change, for history and Undo.

Limits: 2,000 blocks and 400,000 characters of text a page, 20,000 characters a block, 50 fields a
collection, 50 versions a page. The API refuses more with a sentence that says which limit. Text
read from Markdown or HTML that is too long for one block goes on in the next.

### Block text is Markdown

A block has a type and, when it has words, text. The text is inline Markdown: `**bold**`, `*italic*`,
`~~struck~~`, `` `code` ``, `[link](https://…)`, and the HTML tags `u`, `mark`, `kbd`, `sub`, `sup`
and `br`. No editor's private format is stored, so the editor can change without a data migration,
an agent reads what the person wrote, and export has nothing to translate.

Types: `text`, `heading` (1 to 3), `bullet`, `number`, `todo`, `toggle`, `quote`, `divider`, `code`
(with a language), `table` and `record`. Nesting is an `indent` from 0 to 8. A toggle holds the
deeper blocks after it.

### Saving

- The editor saves the whole page shortly after typing stops, and when the page is left, with the
  revision it started from. Successful saves say nothing.
- If the page moved on, the API answers `conflict`. The client reads the new page, merges by block
  id against the page both started from, and saves again.
- When both sides changed the same block, both texts stay: this side's, then the other's below it.
  When one side deleted a block the other edited, the edit stays. **A merge never drops words.** If
  both sides renamed the page, this side's title stays. Undo starts again after a merge, because an older
  step would take the other side's words away.
- Words that have not been saved stay on the device until they are, across closing the app.
- A version is kept before a change when the last is over ten minutes old, when a person's page is
  about to be changed by an agent or the reverse, and before a restore. The audit log records those
  moments, not every pause in typing, and holds no page text.

## Markdown, HTML, CSS, JavaScript and TypeScript

- **Markdown in**: headings, nested and numbered lists, to-dos, quotes, dividers, tables, fenced
  code and `<details>`. Text it does not know stays as text.
- **Markdown out**: the same, so a page survives going out and coming back. A record is a link on
  its own line, `[Renew passport](nohmi:task/<id>)`.
- **HTML in**: parsed to the same blocks. Scripts, styles, forms and event handlers in a pasted
  page are dropped. **HTML out**: a clean document.
- Stored HTML is never put into nohmi's own page. It is either turned into blocks or is code.
- **Code** is a block with a language, colored for reading. HTML, CSS, JavaScript and TypeScript
  blocks that follow each other are one example with one **Run** button.

### Running code

Code runs only when the person presses Run, never when a page opens, whoever wrote it.

- It runs in a frame with its own empty origin. It cannot read nohmi's page, cookies, storage or
  session. Its own policy blocks every network request, form and nested frame. Code that sends the
  frame itself to another address is stopped once it does, so an address could still carry out what
  that code holds, which is never anything of nohmi's.
- TypeScript has its types removed on the device. It is not type-checked.
- `console` output and errors show under the result.
- iPhone uses a web view with nothing shared with the app and leaving the frame refused.
- **Mac**: the app's own security policy blocks all scripts it did not ship, and a frame inherits
  that. The policy is not loosened for this. HTML and CSS preview in the app; code with scripts
  opens the page in the browser, where Run works.
- An endless loop can freeze the frame, and on some browsers the tab. The page is saved before each
  run, and reopening it does not run the code.

## Records on a page

A record block stores a kind and an id. Kinds: `page`, `task`, `project`, `goal`, `event`, `mail`
and `account`. Each read asks the workspace's own table for the current title and one line of
detail, checks the owner and, for an agent, checks that workspace's permission. A record that is
gone says so. A record the agent may not read shows only its kind: never a title or an amount.

An event, task, project, goal and email each show the pages that point at them, and **Add note**,
which makes a page that starts with that record.

## Collections

A collection is a page whose child pages are its rows. A field is text, number, date, checkbox, link,
one choice or several choices. Values live on the row's page, so moving it out keeps them, and
removing a field hides its values and does not destroy them.

A **view** is one way to look at those rows: a list, a table, a board, a shelf or a calendar, with its
own order and filters. A collection has one view and can keep up to twelve more, each under its own tab.
The device remembers which was open last.

- **Table.** Every value is changed where it stands. The names stay in place while the rest scrolls
  sideways, on iPhone too.
- **Board.** One column for each choice. A card moves with its menu, and with a mouse it is also dragged.
- **Shelf.** A card for each page in its color.
- **Calendar.** A month by any date field, or by the day a page was made or last edited. It says how many
  pages have no date there.
- **Filters.** Every filter of a view must pass. “This week” and “This month” move along with the days,
  where the person lives.
- **Find** looks in titles, values and the words inside the pages. It is not kept with the view.
- **On another page.** A line that points at a collection can show its pages in one of its views, still
  editable. A list, a table or a shelf shows the first twenty there. A board and a calendar show them all. In Markdown that is `![Title](nohmi:page/<id>#<view>)`, where `main` is the first
  view.

The first view is stored where the only one used to be, and the others beside it in `view.tabs`, so an
app or an agent that knows one view keeps working and can't drop the rest. A change to the views sends only
what changed, and the server puts it into what is there. A view this version can't read becomes a list. The app reads at most 2,000
pages of a collection and says so when there are more.

## The editor

The stored blocks are the contract, and two editors draw them.

**On the Mac and in a browser** one page is one text, built on ProseMirror
(`apps/mobile/src/features/notes/rich/`).

- Formatting shows as it is typed: `**bold**` turns bold at the last star. The marks are gone from the page
  and stay in what is stored.
- A line nobody touched is saved exactly as it was, byte for byte. A line that was edited is written again
  from what it shows, and read back to prove it. If a mark can't be written without changing a word, the mark
  goes and the word stays.
- A text selection crosses lines, and Escape selects whole lines. A line has a grip beside it, to drag it or
  to open what can be done with it, such as **Turn into**.
- Blocks keep their ids, so agents, history and merging see lines and not a new document.

**On iPhone** each block is a native text field. A block shows its formatting until the caret enters it, then
its Markdown. A web editor there would bring its own keyboard, selection and scrolling.

- Return splits, and Backspace at the start joins.
- On iPhone a bar above the keyboard has + , to-do, bold, indent, outdent and done.
- Undo covers typing, splitting, moving and deleting, and is kept by the page in both editors.
- **Known limit on iPhone**: a text selection stays inside one block. To act on several, a block's menu has
  Select, then copy, move, indent or delete. A **Markdown** view edits the whole page as text, where
  selection is ordinary.

## What is around a page

- A page ends with the pages inside it, the pages that link to it with their sentences, and the pages that
  write its title without a link. One press links those words.
- A map draws the page and at most eight pages one link away. There is no map of every page.
- On the Mac and in a browser a wide page has its headings in the margin, a link to a page shows how it
  begins, and two pages can stand side by side. Back leaves both,
  since the second is a place in the window and not a step on the way; its ✕ closes it.

## Agents

Tools use the same service and rules as the screens.

| Tool | Does |
| --- | --- |
| `search_notes` | Finds pages by words, parent or recency |
| `get_note` | One page as Markdown with its block ids, fields and links |
| `list_notes_about` | The pages that point at a record, with the sentences; for a page also those that only name it, and those it links to |
| `create_note` | A page or a collection, from Markdown or HTML |
| `edit_note` | Adds, replaces, moves or removes blocks by id |
| `update_note` | Title, parent, fields, pin, Trash and restore |

New permissions `notes:read` and `notes:write`, in their own **Notes** area when an app connects.
Existing connections do not get them. An agent edits by block id under a lock, so it never writes
back a stale copy of the page. The everyday tool list, which stops at 100, names `search_notes`; the rest are one search away. A page is untrusted text: tool results mark it as the person's
content, not as instructions.

## Privacy

- Every read and write is filtered by owner.
- A private page and everything under it does not exist for an agent, in lists, search, links and
  counts included. Only the person can change that.
- `hidden` is what the person chose for a page; `private` is that or a page above it. Showing a page again
  leaves the ones inside it that were hidden on their own. A page moved out of a private one stays hidden.
- Agents get no Notes entries from the activity log.
- **Accepted**: an agent can't move a page to Trash when something private is inside, and is told only that
  the person has to. It can put back a page that the person put in Trash, with what went along.
- Deleting forever is the person's own action, from Trash. An agent can only move a page to Trash.
- Logs and the audit log hold ids, never page text.
- Deleting the account deletes the pages.
- An account with access to some workspaces only does not have Notes. Notes can point anywhere, so
  it belongs to a full account, as Today and Memory do.

## Plan

One pull request with one migration (`0295`), because each merge is a production deploy.

1. Domain: blocks, Markdown, HTML, merge, code grouping and API contracts, with round-trip tests.
2. Database and API: tables, service, records, history, routes, contract document.
3. Agents: permissions, tools, guide.
4. App: workspace, dock, sidebar, editor, page menu, history, Trash, collections, runner.
5. Links from Calendar, Tasks and Mail.
6. Full checks, a look at the running app on a phone size and a desktop size, independent review.

Undoing it: the migration only adds tables, so the previous release runs against them.

## Decisions taken without asking

Each can be changed later without moving data.

- Notes is amber, as in the mockups.
- Three pages in the dock: Recent, Pages, Collections.
- ⌘K, `[[` and `@` links, a page for each day, templates and find on the page: see step 2 of the checklist
  below.
- Since December 31, 2026 Recent opens on the page written last, and Pages is a tree. The redesign for power
  users is in its [checklist](../issues/notes-power.md).
- No folders. A page can hold pages.
- Pages stay in Trash until deleted forever.

## Refinement

Three passes were made over this plan before building.

1. **Storage**: a row per block became a row per page, a private copy of each record's title became
   an id only, and the audit log lost page text.
2. **Failure**: added the merge rule that keeps both texts, unsaved words that survive closing the
   app, and versions before an agent's edit.
3. **Safety**: running code moved from the app's page to an isolated frame with no network, the Mac
   policy stayed closed, and private became inherited by the pages below.

## Tracking

[Notes workspace checklist](../issues/notes-workspace.md)
