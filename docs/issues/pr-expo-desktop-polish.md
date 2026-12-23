# Expo Mac and web shell closer to the earlier desktop design

Cooper reviewed the Expo Mac app on December 21, 2026 and asked for the earlier styling and
functionality (PR 562) on the Expo base: normal capitalization, no excess borders, no standing
search bar. Contract: [shell, navigation and motion](../design/mobile-frontend.md#shell-navigation-and-motion).

## Tasks

- [x] Sentence case for labels, buttons, titles and status words; only `nohmi` stays lowercase.
- [x] Remove outlines and divider lines from cards, rows, panes and the agent chat.
- [x] Replace the search bar in the browser and Mac shell with search on request.
- [x] Sidebar cards, counts, projects and lists for Tasks, Mail and Finances.
- [x] The workspace's own conversation beside Mail and Finances.
- [x] Wide Today, one-line Mail rows, and Calendar's week grid as the wide default.
- [x] Account menu at the foot of the rail; one page title in the app bar.
- [x] Habits, trackers and observations require a session instead of failing with a server error.
- [x] Mail shows one pane when the sidebar and agent chat leave too little room for two.
- [x] The docked Finance conversation keeps its own attachment and stays beside Finance records.
- [x] Browser Tasks search in the title row filters the list; it wrote to an unused state before.
- [x] The Mac title bar continues the page canvas, with no line or white band under it.
- [x] The opening and account recovery screens fill the window; recovery was cut off at the top.
- [x] Notices no longer block clicks across the window, and one reconnect notice clears itself.
- [ ] Cooper reviews the reinstalled local Mac app.

## Not in this change

- No signed Mac release and no production web cutover.
- The Vite web app keeps its own casing and borders until it is retired.
- Archive in the Tasks sidebar counts archived lists and projects, not archived tasks.

## Evidence

- `apps/mobile/src/features/shell/browser-shell.test.tsx`, `sidebar.test.ts`,
  `apps/mobile/src/components/navigation.test.tsx`, `apps/mobile/src/features/finances/ledger.test.tsx`,
  `apps/mobile/src/features/calendar/browser-route-screen.test.tsx`,
  `apps/mobile/src/features/mail/mail.test.tsx`.
- `apps/api/src/app.edges.integration.test.ts` calls every documented route without a session.
- `e2e/expo-native-shell.spec.ts` captures the shell and checks drafts and search on request.
- Every page compared in dark, light and narrow windows against demo fixtures.
