# One design for every chat

Outcome: every workspace's chat looks and works the same, and is easy to read at a glance. Cooper asked on
December 31, 2026: "Let's do a slight refactor of how the chat works for all of the workspaces and make it
feel cohesive, like they're all styled the same … super beautiful, interactive, and easy to understand at a
glance … never gets too complicated and it stays visual and easy." The rules are in
[chat](../design/chat.md).

## Decisions

- Tasks and Calendar had chats on the server and no page. They get the same page as the others.
- “Agent chat” opens the chat of the workspace the person is in. nohmi's own chat stays on Today and Notes,
  and is one tap away in a workspace with no agent. December 4's per-workspace channels stand.
- The iPhone page was titled “Coordinator”. It says “nohmi”, the name its messages already carried.

## Done

- [x] Shared bubbles, times, record pills, waiting state, connect card, first screen, starter questions,
  message field and Markdown in `components/chat`; the five separate versions are gone.
- [x] nohmi, Mail and Finances moved onto them, with sending, receipts, read marks, attachments and
  decisions unchanged.
- [x] Tasks and Calendar chat pages, pane, titles and sidebar row.

## Second pass, January 2, 2027

Cooper, after using it on his iPhone: "the chats look different on every workspace … They're sized differently,
padded, weird … in finances, it's especially weird because, like, it's just this weird circle button at the
end, and it feels like it takes you out of the app."

The first pass shared the bubbles but left each page its own frame. On the phone Mail's messages were indented
twice, Finances had no bar and opened from a round button, and Tasks and Calendar covered the workspace.

- [x] One frame, `ChatPage`, owns the margins, the field's place, loading, retry and earlier messages.
- [x] Chat is the last page in the bar of Tasks, Mail, Finances and Calendar. Finances' round button is gone.
- [x] Calendar has a bar once an agent is connected: its day, and Chat.
- [x] Finances' reviews, what changed and automations stay in "…" on its Chat page.
- [x] Seen in the iPhone simulator on January 2: the field is 48 points high and in the same place in all
  four workspaces. Fixed from that look: a short list in a reply lost its first line, messages showed through
  the header, Calendar's round button was under the bar's fade, and the signed-out welcome page crashed.

## Evidence

- `components/chat/*.test.ts(x)`, `features/manager/*.test.ts(x)`, `features/finances/screens.test.tsx`,
  `features/shell/browser-shell.test.tsx`, `components/workspace-bar.test.tsx`.
- Browser at phone and desktop size, light and dark, with the demo account and sample messages: all five
  chats, empty chats, no agent connected, and the pane beside Tasks and Calendar.

- iPhone 17 Pro simulator, demo data, twice on January 2: 18-point margins, a 48-point field 86 points above
  the screen's edge in Tasks, Mail, Calendar and Finances, and 34 in nohmi, which has no bar. Afterwards an
  amount was kept on one line and the fade under the header moved up; those two were not seen there again.

## Remaining

- [ ] Look at it on Cooper's iPhone after the next build.
- [ ] The welcome page's clock is dark on a dark background in light mode.
