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

## Evidence

- `components/chat/*.test.ts(x)`, `features/manager/*.test.ts(x)`, `features/finances/screens.test.tsx`,
  `features/shell/browser-shell.test.tsx`, `components/workspace-bar.test.tsx`.
- Browser at phone and desktop size, light and dark, with the demo account and sample messages: all five
  chats, empty chats, no agent connected, and the pane beside Tasks and Calendar.

## Remaining

- [ ] See it in the iPhone simulator or on the phone after the next build. The browser can't show the
  iPhone's header, keyboard and system fonts.
