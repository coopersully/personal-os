# Open Mail on one page of what matters

Outcome: what Mail asks and the mail that needs something are on one page, and Mail opens there. Cooper
asked for this on December 31, 2026.

## Done

- [x] Decisions and Sorted are one page, **Overview**. It is first in the bar and the page Mail opens on.
- [x] In order: the Decisions stack, everything Sorted had, then **You decided**.
- [x] Every category starts folded to its title and count, with the same part Today uses for “Handled for
  you” (`components/fold.tsx`). The device remembers which ones are open.
- [x] The browser and the Mac have the page too. A conversation opened there opens beside the inbox.
- [x] The bar, the sidebar, the workspace switcher and the Mac's Go menu open the first page.

## Remaining

- [ ] See it on an iPhone in the next build.

## Evidence

- `components/fold.test.tsx`, `navigation/workspace-pages.test.ts`, `features/mail/inbox-picture.test.tsx`,
  `features/mail/browser-overview.test.tsx`, `features/mail/mail-navigation.test.tsx`,
  `features/decisions/mail-decisions.test.tsx`, `e2e/workspaces.spec.ts`.

## Decisions

- The page is called Overview, like the first page of Finances.
- The Decisions stack does not fold, as on Today. With nothing to ask, it is not there.
- `/mail` stays the inbox's address, so notifications, widgets and saved links keep working.
- `/mail/decisions` stays for links to one decision.
