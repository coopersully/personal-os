# Shared redesign rules

- **Status:** Living, started December 8, 2026.
- **Applies to:** every UX redo in this folder: [iphone/](iphone/), [desktop/](desktop/) and
  [rituals/](rituals/), and any later one.
- **Source of truth:** where designs conflict, the iPhone Finances redesign wins (Cooper,
  December 8). Its code is the reference for every component below.

Each redo adds its own spec in its folder. Anything used by more than one surface belongs here,
so the iPhone, the Mac, the web and rituals share one set of parts. When a redo changes a shared
part, it changes this file in the same pull request.

## The approach

Every redo starts from what the surface is for, not from the screens it replaces. Before drawing
anything, write down the job: what the person wants to know or decide there, and what they
would miss if it disappeared. Then build each page from that job. A cleanup of the old screen is
not a redesign.

## Page anatomy

Every workspace page reads the same way, top to bottom:

1. **The answer.** One sentence that answers the workspace's question, with the number that
   matters in large type ("$1,240 left after bills"). Widgets, the menu bar and Siri read the
   same answer.
2. **Ritual card**, only when a ritual this workspace owns is due ([rituals](rituals/spec.md)).
3. **Needs you.** Decision previews. Hidden when empty, never an empty box.
4. **Next.** What's coming in this workspace.
5. **The rest.** Lists, history and detail, for when you want to look around.

Chat and add are floating glass buttons, not page content.

## Components

### Decision card

One card for every yes/no decision anywhere in nohmi: workspace decisions, ritual Decide steps,
Today's stack.

- The item at the top, drawn the way that record is drawn elsewhere (a transaction looks like a
  transaction row), with one line of context ("Due Wed · found in Mail").
- The question in large type, with the suggested value in it: "File it under **Subscriptions**?"
- The record is drawn as that record, on its own inset inside the card: a transaction is a
  transaction row (glyph, merchant, account and day, signed amount), never a line of plain text.
- The suggestion inside the question is set apart in the workspace's color.
- At most one edit control under the question, and it looks like a button: a bordered pill with
  an icon and a chevron ("Choose another category"). It opens a list that shows each option's
  glyph and checks the current suggestion. Never plain secondary-text links.
- No free-text "Add info" on the card. Anything worth saying about the item goes to the agent in
  chat, which already carries the decision with the message.
- No and Yes. Yes is filled with the owning workspace's color.
- **Glint border:** every decision wears a thin border in its workspace's color with a slow,
  soft gradient that drifts around it. Visible but never distracting. Reduce Motion keeps the
  still border and drops the movement. The iPhone draws it as a faint base line (30% of the
  workspace color) under a glow covering about half the border, built from 16 slices whose
  strength rises and falls on a smooth curve, so it reads as one gradient. It makes one unbroken
  lap every seven seconds. Reference: `components/decision-glint.tsx` on the iPhone branch.
- Every answer comes back as a toast with Undo.

### Decision preview, then open in chat

Wherever a decision is not open (Today, a workspace's Needs you, the menu bar), it shows as a
**preview**: the real card, cropped to its top, fading into the page, with its glint. "Needs
you · 1 of 3" sits above it when there are more. Tapping or clicking it **opens the decision in
chat**: the workspace's channel opens with the full card docked at the bottom, above an "Ask
about this…" field. Typing folds the card into an attachment chip so the conversation stays
about that item. Reference: `DecisionPreview` in `features/finances/needs-you.tsx`.

While a decision is open on the chat field, the two are one shape: the card's bottom corners and
the field's top corners square off where they meet, a hairline separates them, and a single glint
runs around both. Opening and folding animate the corners (about 220 ms) rather than jumping.
Reference: `DockJoin` in `features/finances/dock-join.ts`.

The crop and fade are one shared part, `components/decision-peek.tsx` (`DecisionPeek`): the
whole glimpse is a single button, its contents take no touches and are hidden from assistive
technology, and the fade steps into the page's canvas color. On Today the preview opens agent
chat with the decision expanded above the composer, even if it had been collapsed there
(`/agent-chat?decision=open`). Inside a workspace it opens that workspace's chat.

- iPhone: swipe right for the main answer, left for the other, down or close keeps it for later.
- Mac: Y and N answer, J and K move through the stack, Escape keeps it for later.

### Glass buttons

The floating chat and add buttons use the one Liquid Glass button (`glass-button.tsx`): primary
ink on glass, an icon-only control is always a circle, and size is fixed (bar 44, floating 56,
dock 62 points). Floating buttons use the dock size, 20 points from the right and bottom edges.
Add sits directly above chat (12 points apart) where there is a chat button, otherwise as low as
it can go: just above the tab bar where there is one. Reference: `WorkspaceFloatingButton` in
`components/workspace-add-button.tsx`. Today has chat only. The Mac draws the same buttons
with the system glass material where available.

### Account menu

Opened from the round avatar (the n in the secondary color on a plain round avatar).

1. You: name and email.
2. Divider.
3. Settings, with two smaller indented rows joined to it by a curved connector line: the settings
   for the workspace you're in (for example "today settings", with that workspace's icon) and
   "agent settings".
4. Divider.
5. Log out, with the exit icon.

Agent chat is not in the menu; it is the chat button.

### Workspace statuses

The workspace switcher (iPhone) and the sidebar (Mac) give each workspace one line of status,
using the same strings on both:

| Workspace | Example |
| --- | --- |
| today | 5 overdue · 10 due |
| tasks | 5 overdue · 4 done |
| mail | 2 unread |
| finances | 1 need you |
| calendar | Next 10:30 AM · 9 left |

### Tour

A first-sign-in tour of four steps, once per device, never again after it's finished or closed:
switching workspaces, search, settings and your agent, and how your agent's decisions reach you.
Each step pulses a ring on what it points at, has Back and Next, and an X that ends the whole
tour. Using the thing a step points at moves the tour on. Reference: `app-tour.tsx`.

### Ritual card

A due ritual is its own card above Needs you: owner ("Ritual · Tasks"), name, one line of what's
ready, streak, Skip and Start. It never opens by itself or covers the screen. Full rules are in
[rituals/spec.md](rituals/spec.md).

### Select lists

Every list of choices opens with a search field at the top that already has focus, so typing
narrows it at once: categories, lists, projects, accounts, places. The keyboard comes up with the
sheet, dragging the list puts it away, and a search with no match says so in one line. Very short
fixed choices (three or four options) may use the platform's native menu instead.

### Toasts

All action feedback is one compact Sonner toast with a short title on one line, updated from
loading to the outcome, with Undo for ten seconds where the change has an inverse. Successful
autosaves stay silent. The rules are in [feedback.md](../feedback.md).

## Style

- **Type:** Geist for text, DM Mono for times, amounts and counts.
- **Color:** neutral chrome from the design tokens. Color belongs to workspaces: calendar blue,
  tasks purple, mail pink, finances green, used for workspace icons, decision Yes and glint, and
  nothing decorative.
- **Copy:** plain sentences, sentence case, lowercase "nohmi". No slogans, streak warnings or
  urgency theater.
- **Errors:** a failed source is one line where its content would be, with Retry. Never a modal
  that blocks the rest.
- **Empty:** a quiet line or icon, never a nested card or dashed box.

## Load-in and motion

[loading-and-motion.md](../loading-and-motion.md) is the contract. In short: the frame stays
mounted, each region shows a skeleton in its own shape, content fades in where the skeleton was,
cached content shows at once, and a refresh never replays the entrance. The iPhone adds a short
staggered rise for page sections (under half a second in all); the desktop spec proposes the same
for the Mac. Reduce Motion turns all of it off.

## Where each redo lives

| Surface | Folder | Status |
| --- | --- | --- |
| iPhone | [iphone/](iphone/spec.md) | Building on `claude/project-thread-ck9oak` |
| Mac | [desktop/](desktop/) | Mockups for review |
| Rituals | [rituals/](rituals/) | Spec drafted, PR 526 |
