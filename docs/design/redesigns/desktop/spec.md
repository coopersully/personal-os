# Desktop app redesign

- **Status:** Draft for review, December 8, 2026. Open questions answered the same day. Mockups only; nothing is built.
- **Owner:** Cooper
- **Canvas:** [nohmi desktop redesign](https://claude.ai/artifact/SSKHRURjZmACcrrmpjitqz)
- **Audit it answers:** [nohmi desktop UX audit](https://claude.ai/artifact/Kt2ECagK5S7pYgnDzmrwjQ)
  (73 screens, 87 findings, recorded December 8 on demo data)
- **Related:** iPhone redesign in [../iphone/](../iphone/), rituals in
  [../rituals/spec.md](../rituals/spec.md) (PR 526), workspace agents and the coordinator in
  `docs/specs/workspace-agents.md` (PR 525), [loading and motion](../../loading-and-motion.md)

**Shared design rules.** Components and style rules used by more than one surface live in
[shared.md](../shared.md) and win over anything here. Where designs conflict, the iPhone Finances
redesign is the source of truth (Cooper, December 8). This spec only adds what is particular to
the Mac.

## Starting over

The first mockups cleaned up today's screens. This version starts from the question Cooper asked
for every redo: what is this for? It keeps the audit's fixes, but each screen is now built from
the job it does, not from the screen it replaces.

### What nohmi is for

nohmi's promise is that at any moment it shows what matters next, what is happening, what is
still possible today, and what an agent did or wants to do (master design, section 2). The person
keeps the decisions; agents do the upkeep.

### What the Mac is for

The iPhone is where you glance and decide in seconds, away from a desk. The Mac has two other jobs:

1. **Sitting down to get through things.** Clearing the decisions that piled up, working through
   mail, planning the week, looking at a month of spending. This needs room, a keyboard, and the
   list and the detail side by side.
2. **Staying quietly present while you work in other apps.** The menu bar shows the answer and
   anything due. A shortcut adds a thought to nohmi from anywhere. One notification when
   something truly needs you.

So the Mac app is **not** the iPhone stretched wide, a dashboard of everything, or a chat app.
It is the same answers and decisions as the iPhone, with more room to act on them in bulk, and a
light presence the rest of the time.

### What we keep from the audit

Every board on the canvas lists the audit findings it fixes. The biggest ones:

- Five columns at once (sidebar, nav, content, chat, inspector) become a sidebar and one page.
  Chat and the inspector open only when asked for.
- The same decision showed in up to four places. Now it shows once where it belongs, and once on
  Today if the coordinator ranks it.
- Errors blocked the whole window with a modal. Now a failed source is one line where its content
  would be, and the rest keeps working.
- The ritual covered the screen and made skipping hard. Now it rests as a card (rituals spec).

## How every page is built

Every workspace page has the same anatomy as the iPhone Finances redesign, top to bottom:

1. **The answer.** One sentence, with the number that matters in large type. "$1,240 left after
   bills." "2 things need you. Next: Design review at 10:30." It is what the menu bar and widgets
   show for this workspace.
2. **Ritual card**, only when one owned by this workspace is due (rituals spec).
3. **Needs you.** One decision preview (shared.md): the top card, cropped, fading into the page,
   with its workspace-colored glint and the edges of the next cards stacked beneath it. Clicking it
   opens it in chat. Hidden when empty.
4. **Next.** What is coming in this workspace: the next events, today's tasks, bills before
   payday, replies you're waiting on.
5. **The rest**, for sitting down: the full list, the week, the month's spending. On the Mac this
   is where the room goes, as tables, a week grid, or a list with a reading pane.

Two glass buttons float at the bottom right of every workspace, as on the iPhone: **chat**
(⌘J), and **add** (⌘N) directly above it. Today has chat only.

## The window

- **Sidebar, fixed width.** At the top, the account avatar (shared.md account menu). Under it,
  the five workspaces, each with its one-line status, the same strings as the iPhone switcher
  ("5 overdue · 10 due", "2 unread", "1 needs you", "Next 10:30 · 3 left"). The open workspace's
  sections nest under it with a connector line. Nothing else lives in the sidebar.
- **Toolbar.** A search field scoped to the workspace you're in ("Search Finances"), as on the
  iPhone. ⌘K opens the command palette for everything else: jump anywhere, add anything, run
  any action. No other buttons; creation and chat are the glass buttons.
- **The page**, at a readable width, using the anatomy above.
- **Chat panel.** ⌘J or the chat button opens the workspace's channel as a panel on the right,
  400 points wide, pushing the page over. On Today it is the coordinator ("nohmi"). A decision
  opened from a preview docks at the bottom of the panel, above "Ask about this…", exactly like
  the iPhone. Escape closes the panel; an open decision stays for later. A pop-out button in the
  panel's header moves the chat into its own window, which you can keep beside other apps; closing
  that window puts chat back in the panel (Cooper, December 8).
- **Inspector.** Selecting a record (an event, a task, a transaction) shows its detail in the
  same right-hand place, replacing chat. One right panel at a time.
- **Toasts** at the bottom center of the page, clear of the glass buttons, using the shared
  one-line toast.

## Keyboard

The Mac is where keyboard use matters. Every action on a page has a key, shown in menus and
tooltips, never as permanent clutter.

| Key | Does |
| --- | --- |
| ⌘1–⌘5 | Today, Calendar, Tasks, Mail, Finances |
| ⌘K | Command palette |
| ⌘F | Search this workspace |
| ⌘J | Open or close chat |
| ⌘N | Add in this workspace |
| ⌥Space (anywhere) | Quick add from any app |
| J / K | Next and previous row or decision |
| Y / N | Yes or No on the open decision |
| Return | Open the selected row; in a ritual, confirm the suggestion |
| Escape | Close the panel or ritual, keeping what you did |
| ⌘Z | Undo the last change (toast shows it) |

## Workspaces

Each section names the workspace's job, then what its page shows.

### Today: what matters now and next, across everything

- **Answer:** "2 things need you" with "Next: Design review at 10:30 · leave by 10:20" beneath.
  When clear: "You're clear", with the next thing.
- **Ritual card** above Needs you when one is due (rituals spec). Start opens the ritual inline
  as a short list, keyboard first; it never covers the window.
- **Needs you:** the coordinator's single stack from every workspace, ranked, with a reason per
  row. Each preview wears its own workspace's glint color.
- **Your day:** one timeline that mixes events and tasks that have a time, with free gaps shown
  as gaps ("Free 1:00–3:30"). This is the Mac's version of "plan with reality": you can drag a
  task into a gap.
- **Coming up:** later rituals and the first thing tomorrow.
- **Quiet footer:** when each workspace agent last checked, as a line, not a panel.
- **First day:** before the coordinator is set up, the answer area becomes the one setup step that
  matters: connect your agent (workspace agents spec, setup step 2). Today still works by hand.

### Calendar: does my time fit, and what's next?

- **Answer:** "Next: Design review at 10:30" and "2 h 30 m free this afternoon".
- **Needs you:** conflicts the Calendar agent found ("Dentist overlaps your 2:00 call. Move the
  call to 3:30?") and events found in Mail ("Add Dinner at Lucia's, Fri 7:30?").
- **The week:** the full week grid, with tasks that have a time drawn as dashed blocks, so time
  and to-dos are seen together. The sidebar lists calendars with show/hide, not view tabs.
- **Event:** selecting one opens it in the inspector: time, place, people, leave-by, and the
  record it came from.

### Tasks: what do I owe, and when will I do it?

- **Answer:** "3 due today · 1 overdue".
- **Ritual card** on Sunday: the Sunday plan (Tasks picks what, Calendar picks when).
- **Needs you:** to-dos found in Mail ("Add 'Send W-9 to Jordan', due Fri?") and stale tasks
  ("Still doing 'Renew passport'?").
- **Next:** today's list, then the next few days.
- **The rest:** lists and projects in the sidebar; a project page shows its tasks by section.
  Selecting a task opens it in the inspector with its source (the email it came from).

### Mail: which conversations need me, with everything else handled

The Mail agent's goal is inbox zero by default, so the page leads with what's left for you, not
with the inbox.

- **Answer:** "1 needs you" with "14 filed since 6 AM".
- **Needs you:** replies the agent prepared, as decisions ("Send this reply to Sam?") with the
  draft in the preview, and new senders ("Let Lucia's Kitchen into your inbox?").
- **Next:** waiting on, the conversations where you replied and no one has answered yet.
- **The rest:** the inbox as a list with a reading pane, two columns, for when you sit down to
  read. Filed mail is grouped by list (Receipts 6, Newsletters 5) and collapsed.
- **No agent yet:** Mail works by hand as a plain inbox, with one "Add an agent" card above it.

### Finances: am I okay, and what needs a decision?

Follows the iPhone Finances redesign one to one.

- **Answer:** "$1,240 left after bills", with how it's worked out on click.
- **Needs you:** categorization, new subscriptions, budget changes.
- **Next:** bills before payday.
- **This month:** spent so far against pace.
- **The rest, in the sidebar:** Spending (categories and their transactions in one table, with
  the transaction in the inspector), Plan (budget and cash flow), Accounts (Add account goes
  through Plaid).

## Settings

Settings opens from the account menu (shared.md) as its own window section, with the same
sidebar showing settings sections instead of workspaces.

- **Workspace settings** (today settings, mail settings, …): sources, the agent, rules,
  notifications. Opened from the account menu's indented row for the workspace you're in.
- **Agent settings:** the coordinator and each workspace agent: connected or not, last run,
  next run, what it may do, pause, disconnect. "Add an agent" is the same four steps as the iPhone.
- **Rituals:** the list and the editor, as in the rituals spec.
- **About you:** the memory the agents keep, readable and editable (User Knowledge).
- **This Mac:** open at login, menu bar, notifications, the quick add shortcut, and "Show due
  rituals on the desktop" (off by default, rituals spec).

## Setup and global states

- **Sign in:** one card, nohmi mark, Continue with Apple or Google.
- **First run:** the coordinator is the first agent (workspace agents spec). One screen: what
  your agent will do, the message to paste into Claude or Codex, and "Skip, I'll use nohmi by
  hand".
- **Tour:** the same four steps as the iPhone, pointed at the Mac's places: the sidebar
  workspaces, search, the account menu, and how decisions reach you. Pulsing ring, Back, Next,
  and an X that ends it. First sign-in on this Mac only.
- **Loading:** the shared load-in (shared.md): the window frame stays, each region shows a
  skeleton in its own shape, and content fades in where the skeleton was.
- **Offline:** the last known state stays readable with one line at the top, "Offline since 9:42.
  Changes will sync when you're back." Actions that need the network say so on use.
- **A source fails:** one line in place of its content with Retry, never a modal.

## Mac presence

- **Menu bar:** the nohmi mark, with one dot when a ritual is due or something needs you. Its
  dropdown shows Today's answer, the top decision preview (Y/N work there), a due ritual row, and
  "Open nohmi". It is the Mac's widget.
- **Quick add (⌥Space):** a small floating field from any app. Type a task, an event or a
  question; nohmi files it in the right workspace and says where in one line.
- **Notifications:** one per thing that truly needs you, with Yes and No on the notification when
  the decision allows it. Never a follow-up for the same thing.
- **The pet and floating card** from earlier builds become settings, off by default.

## Decided

Cooper answered the three open questions on December 8:

1. **Load-in stagger on the Mac: yes.** The Mac uses the iPhone's short staggered rise.
2. **Chat: a side panel that can pop out into its own window.**
3. **Quick add from anywhere: ⌥Space**, on by default.

## Build order (after review)

1. Window shell: sidebar with statuses, scoped search, glass buttons, right panel.
2. Shared decision preview and open-in-chat on Today and Finances.
3. Each workspace page in the order Finances, Today, Mail, Tasks, Calendar, matching the iPhone.
4. Menu bar dropdown and quick add.
5. Settings sections, then the tour.
