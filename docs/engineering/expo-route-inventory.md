# Expo migration route and artifact inventory

Inventory for NOH-141 (work package 01) of the Expo platform migration (NOH-140). It extends the
[browser route and release matrix](expo-web-migration.md#browser-route-and-release-matrix) with exact
path, query and fragment shapes, reverse links, build consumers and open migration work. The
[target architecture and migration plan](../implementation/specs/2026-12-05-target-architecture-and-migration.md)
(sections 8, 9 and 14) defines the packages named here.

- **Taken at:** `663f3da68b63663320e52d349b3a0a446e1764d5` (branch base, December 5, 2026). Code at this SHA is the authority; re-run the checks below before relying on a row.
- **Focused check:** `pnpm test:expo-routes` passed: 5 files, 38 tests (tasks 18, calendar 11, mail 2, finances 2, web layout 5).
- **Scope:** four Expo route guards (`apps/mobile/src/features/{tasks,mail,calendar,finances}/web-route.ts`), the Expo web layout allowlist, the React Router tree in `apps/web`, the Tauri/macOS entries, service workers and public outputs, build and release consumers, and open pull requests.
- **Not covered:** native-only iPhone routes with no browser URL (listed once in B-9), API routes under `/v1` and `/mcp`, and in-page state that never reaches the URL.

How to read it. A **guard** decides, from `pathname` and `search` only, whether Expo owns a URL; the
fragment is never inspected and is carried through `enter` (`apps/mobile/src/app/_layout.web.tsx:118`).
A trailing slash is stripped before the guard runs (`apps/web/src/components/expo-workspace.tsx:22`).
When no guard claims a URL, the React Router tree in `apps/web/src/app.tsx` renders it. **Vite release**
is what the same URL does on the shipping Vite artifact today. **Verification** names an existing
test that exercises the shape, or `gap` with the package that closes it.

## Owner key

Package numbers come from section 14 of the plan. The NOH numbers are the issue mapping supplied for
this work; confirm them in Linear. Packages 24 and 25 had no supplied issue number.

| Code | Package (NOH) | Covers |
| --- | --- | --- |
| TASKS | 10 (NOH-148) | Tasks, Reminders, containers, task detail destinations |
| CAL | 11 and 12 (NOH-149, NOH-150) | Calendar navigation and mutations |
| MAIL | 13, 14, 15 (NOH-151, NOH-152, NOH-153) | Mail browsing, recovery, composing |
| FIN | 16 and 17 (NOH-154, NOH-155) | Finance navigation and actions |
| SHELL | 18 (NOH-156) | Sign-in, setup, recovery, session gates, return targets |
| TODAY | 19 (NOH-157) | Today, manager chat, decisions, search |
| SET | 20 (NOH-158) | Settings and device surfaces |
| PUB | 21 (NOH-159) | Public pages and static outputs |
| PWA | 22 (NOH-160) | Service workers and offline shell |
| MAC | 23 (NOH-161) | Tauri and macOS entries |
| IOS | 24 | iPhone links, push and notifications |
| CONV | 25 | Route convergence and alias retirement |
| REL | 26 (NOH-164) | Docker, CI, Playwright, release wiring, Windows disposition |

## A. Expo route guards: positive and fallback shapes

Positive means the Expo route owns the URL on the local Expo host. Fallback means the existing web
UI renders it. "Vite release" is the behavior on the shipping artifact for the same URL.

### A-T. Tasks guard (`tasks/web-route.ts`)

| ID | URL shape | Local result | Vite release | Owner | Verification |
| --- | --- | --- | --- | --- | --- |
| A-T1 | `/tasks`, `/reminders`, with or without `?q=` | Expo | Web Tasks or Reminders | TASKS | `tasks/web-route.test.ts` (supported cases) |
| A-T2 | `/tasks?view=<workspace view>` plus canonical filter, `sort`, `group`, `details=notes,estimate,tags,none`, `lifecycle` keys, including `dueAfter`/`dueBefore` | Expo | Web Tasks | TASKS | `tasks/web-route.test.ts` |
| A-T3 | `?task=<id>`, `?reminder=<id>`, `?list=<id>`, `?project=<id>`, `?list=<id>&task=<id>` with valid ids | Expo | Web Tasks | TASKS | `tasks/web-route.test.ts` (list plus task, project); bare `?reminder=` only through `detailScope` |
| A-T4 | `?view=lists`, `?view=projects`, `?archive=all` with `containerStatus` in all/active/archived/completed/cancelled and `containerSort` in updated/newest/name/target | Expo | Web Tasks | TASKS | `tasks/web-route.test.ts` |
| A-T5 | `/tasks/views`, `/tasks/lists`, `/tasks/projects` with no query | Expo | Workspace wildcard to `/today` (`apps/web/src/app.tsx:1900`) | TASKS | gap: no guard case; native screens in `app-tests/task-routes.test.tsx` |
| A-T6 | `?archive=list&list=<id>`, `?archive=project&project=<id>[&list=<id>]`, with container filters, `q` and a selected `task` (NOH-148) | Expo: the archived container, read-only, every lifecycle; a container that is not archived recovers to `?archive=all` | Web Tasks (`apps/web/src/features/tasks/page.tsx:246-252` writes these) | TASKS | `tasks/web-route.test.ts`; `tasks/browser-workspace.test.tsx` |
| A-T6b | Any other `archive` value, or an archive link without its container id, with a view, reminder, `from`, directory key or repeated key | Web | Web Tasks | TASKS | `tasks/web-route.test.ts` (fallback) |
| A-T7 | `?review=open` or any key outside the allowlist | Web | Web Tasks review overlay (`features/reviews/flow.tsx:78`) | TASKS | `tasks/web-route.test.ts` (`?review=open`) |
| A-T8 | Unrecognized `view`, malformed `project`/`list`/`task`/`reminder` id, unknown `sort` | Web | Web Tasks | TASKS | `tasks/web-route.test.ts` |
| A-T9 | `/tasks/views`, `/tasks/lists`, `/tasks/projects` with any query | Web | Wildcard to `/today`; destination must be explicit | TASKS | `tasks/web-route.test.ts` (`/tasks/lists?containerSort=`) |
| A-T10 | Invalid `containerStatus`, `containerSort` or `details` value on a directory or filtered shape | Web | Web Tasks | TASKS | `tasks/web-route.test.ts` |
| A-T11 | Legacy queries: reminders `?view=completed`, tasks `?view=scheduled` | Expo after `canonicalWorkspaceParams` | Web normalizes the same keys | TASKS | `tasks/web-route.test.ts` (`detailScope` case) |
| A-T12 | `/tasks/`, `/reminders/` (trailing slash) | Slash stripped, then as above | Same | TASKS | gap |
| A-T13 | Any fragment, for example `#next` | Ignored by the guard, preserved by `enter` | Preserved by React Router | SHELL | `app-tests/web-layout.test.tsx` (`enter` keeps `#next`) |

### A-C. Calendar guard (`calendar/web-route.ts`)

| ID | URL shape | Local result | Vite release | Owner | Verification |
| --- | --- | --- | --- | --- | --- |
| A-C1 | `/calendar?view=day`, `?view=agenda&date=YYYY-MM-DD` (real date), in any key order, with optional `follow` and `weekends` (`0` or `1`) | Expo; `follow` and `weekends` are kept on every change so the grid gets them back (NOH-149) | Web Calendar | CAL | `calendar/web-route.test.ts`; `calendar/browser-route.test.ts` |
| A-C2 | `/calendar?event=<id>` with no `view`; `?view=day\|agenda&event=<id>` | Expo; closing keeps date, view and options. A repeating event opens in Expo like any other record (NOH-150 retired the week-grid handoff) | Web Calendar | CAL | `calendar/web-route.test.ts`; `calendar/browser-route-screen.test.tsx` |
| A-C3 | Bare `/calendar`, or only `date`/`follow`/`weekends` | Web: the default layout follows the account's view preference and viewport, and the DOM grid is not yet composed in Expo | Web Calendar (default layout) | CAL | `calendar/web-route.test.ts` |
| A-C4 | `?view=week`, `?view=month` | Web (DOM grid with keyboard navigation) | Web Calendar | CAL | `calendar/web-route.test.ts`; round trip in `calendar/browser-route.test.ts` |
| A-C5 | Unmodeled keys (`series`, `layout`, …) and `review` | Web | Web Calendar | CAL | `calendar/web-route.test.ts` |
| A-C6 | Impossible date (`2026-02-30`, `2027-02-29`), unknown `view`, malformed event id, `follow`/`weekends` other than `0`/`1`, repeated keys | Recovery to `/calendar` with a notice (shared contract), then Web | Web Calendar | CAL | `calendar/web-route.test.ts`; `calendar/browser-route.test.ts` |
| A-C7 | Server search link `/calendar?follow=0&date=<d>&event=<id>` (`apps/api/src/workspace-search/sources.ts:27`) | Reordered to canonical, then Expo; closing opens the grid at `<d>` without following now | Web Calendar | CAL | `navigation/dispatch.test.ts`; `calendar/browser-route.test.ts` |

### A-M. Mail guard (`mail/web-route.ts`)

| ID | URL shape | Local result | Vite release | Owner | Verification |
| --- | --- | --- | --- | --- | --- |
| A-M1 | `/mail`; `?q=<=200 chars>`; `?unread=1`; `?view=drafts|sent|starred|snoozed`; `?compose=new` (with or without `thread`); `?thread=<id>&compose=reply` (NOH-153) | Expo | Web Mail | MAIL | `mail/web-route.test.ts` |
| A-M2 | `?thread=<id>&account=<id>`, `?mailbox=<id>`; repeated `account` allowed | Expo | Web Mail | MAIL | `mail/web-route.test.ts` (single account); repeated `account` gap |
| A-M3 | `?layout=desktop`, `?compose=reply` without `thread`, malformed id, `?view=starred&unread=1`, `?view=snoozed&mailbox=<id>`, repeated `view`, `?unread=0` | Web | Web Mail | MAIL | `mail/web-route.test.ts` |
| A-M4 | `q` longer than 200 characters; `view=drafts` with `thread` | Web | Web Mail | MAIL | gap |
| A-M5 | Server search `?view=all&thread=<id>` (`sources.ts:96`); `?view=questions` (`apps/api/src/mail-stewardship-service.ts:1581`); `?review=<id>` | Web | Web Mail | MAIL | gap |
| A-M6 | `/mail/decisions` (guard returns false; path is in the layout allowlist, B-4) | Expo through B-4 | Demo decisions or `/mail?review=open` | TODAY | `mail/web-route.test.ts` (false); `app-tests/web-layout.test.tsx` (owned) |

### A-F. Finance guard (`finances/web-route.ts`)

| ID | URL shape | Local result | Vite release | Owner | Verification |
| --- | --- | --- | --- | --- | --- |
| A-F1 | `/finances`, `/finances/chat` with no query | Expo | Web Finance overview or conversation | FIN | `finances/web-route.test.ts` |
| A-F2 | `/finances/accounts` with optional single `accountSearch` | Expo | Web Finance accounts | FIN | `finances/web-route.test.ts` |
| A-F3 | `/finances/spending?period=today|week|month|custom&mode=Summary|Transactions` | Expo | Web Finance spending | FIN | `finances/web-route.test.ts` (month plus Transactions only) |
| A-F4 | `/finances/plan?view=Budget|Cash flow|Wealth` | Expo | Web Finance plan | FIN | `finances/web-route.test.ts` (Cash flow only) |
| A-F5 | `/finances/assistant?view=For you|Conversation|Activity` | Expo | Unhandled by the Finance switch, so it redirects to `/finances` (`apps/web/src/features/finances/workspace-page.tsx`, default case) | FIN | gap: assistant has no guard case and no Vite counterpart |
| A-F6 | `?message=<id>` on chat, `?review=open`, `?financeTask=approve`, `period=year`, `?layout=expanded`, any other key or value | Web | Web Finance | FIN | `finances/web-route.test.ts`; `e2e/expo-workstation.spec.ts:88-95` (`layout=expanded`) |
| A-F7 | Repeated keys, for example `?period=week&period=month` | Web | Web Finance | FIN | gap |
| A-F8 | `/finances/transactions`, `/cashflow`, `/subscriptions`, `/wealth`, `/automations`, `/activity`, `/setup`, `/review`, `/reviews/<id>`, `/budgets`, `/imports`, `/health` | Web | See W-12 | FIN | `finances/web-route.test.ts` (`/transactions` only); the rest gap |

## B. Expo layout path allowlist (`apps/mobile/src/app/_layout.web.tsx:27-69`)

These exact paths are owned by Expo with any query or fragment. They do not pass through a guard.
On the Vite release none has a route, so each reaches the workspace wildcard and redirects to Today
(`app.tsx:1900`) except where noted.

| ID | Paths | Vite release | Owner | Verification |
| --- | --- | --- | --- | --- |
| B-1 | `/today` | Web Today (`app.tsx:1812`) | TODAY | `app-tests/web-layout.test.tsx`; `e2e/expo-workstation.spec.ts` |
| B-2 | `/reviews` | Demo decisions; others redirect to `/settings?page=profile` (`app.tsx:1857`) | TODAY | `navigation/dispatch.test.ts` (owned); `app-tests/decision-routes.test.tsx` (cross-workspace stack); `decisions/finance-decisions.test.tsx` (failed and denied sources) |
| B-3 | `/messages`, `/agent-chat` | `/messages` is Web Messages; `/agent-chat` hits the wildcard. On the Expo host `/agent-chat` is replaced with `/messages`, query kept (`app/agent-chat.web.tsx`, NOH-157) | TODAY | `app-tests/decision-routes.test.tsx`; `app-tests/web-layout.test.tsx` (`/messages`); `app-tests/messages-aliases.test.tsx` |
| B-4 | `/calendar/decisions`, `/mail/decisions`, `/mail/managed`, `/tasks/decisions`, `/finances/decisions` | Demo decisions, or `/{workspace}?review=open`; Mail adds a link to `/mail?review=open` (`app.tsx:1773-1810`); `/mail/managed` hits the wildcard | TODAY | `app-tests/decision-routes.test.tsx`; `e2e/expo-workstation.spec.ts:98` |
| B-5 | `/task-browser`, `/task-container`, `/task-containers`, `/task-editor`, `/task-preferences` | Wildcard to Today; the detail trace is in [expo-web-migration.md](expo-web-migration.md#today-to-task-detail-and-sign-in-return-trace) | TASKS | `e2e/expo-workstation.spec.ts:79-82` for `/task-editor`; no `owns` assertion for any of the five |
| B-6 | `/calendar-event`, `/calendar-event-blocks`, `/calendar-event-edit` | Wildcard to Today | CAL | gap |
| B-7 | `/finance-account`, `-account-duplicate`, `-account-edit`, `-automation-new`, `-automations`, `-budget-category`, `-budget-edit`, `-budget-plan`, `-cashflow`, `-chat-reference`, `-goal`, `-goal-edit`, `-goal-progress`, `-import`, `-notification`, `-reviews`, `-setup`, `-transaction`, `-transaction-edit` | Wildcard to Today | FIN | gap |
| B-8 | Navigation owner for these paths: `navigationOwnerForLocation` treats `/task-*`, `/calendar-event*`, `/finance-*` as workspace routes (`apps/web/src/navigation/manifest.ts:46-81`) | n/a | SHELL | `apps/web/src/navigation/manifest.test.ts` |
| B-9 | Native-only screens with no browser owner: `/sign-in`, `/profile`, `/monitoring`, `/settings/*` (agents, calendar, connections, finances, goals, mail, notifications, rituals, security, plus `app`, `guidance`, `personal`, `workspaces`, `workspace-tour`), `/mail/{chat,compose,mailboxes,review}`, `/finances/{manage,money,planning}`. On web these fall to the compatibility router; `/settings` is Web Settings through the `settings` navigator group | `/settings` is Web; deeper paths hit the wildcard | SET | Browser: none (gap recorded). iPhone: `nativeDestination` maps every canonical Settings section to its native screen (`navigation/destinations.test.ts`); `desktop`, `pet` and `wallpaper` have none; search keeps record screens for Settings links (`search/destinations.test.ts`) |

## C. Web React Router tree (`apps/web/src/app.tsx`)

Routes the compatibility router resolves when Expo does not own the URL. This is also exactly what
the shipping Vite artifact serves.

| ID | URL shape | Behavior (file:line) | Owner | Verification |
| --- | --- | --- | --- | --- |
| W-1 | `/` | Signed out: landing; signed in: redirect to `/today`; the Tauri shell is exempt (`app.tsx:633-635`) | SHELL | `e2e/public-documentation.spec.ts:17` |
| W-2 | `/login`, `/signup`, `/forgot-password`, with optional trailing slash | Auth screen when signed out; signed in redirects to `authenticationDestination` (`app.tsx:637`, `app.tsx:645`; `auth-navigation.ts:1-5`) | SHELL | `public-site/auth-navigation.test.ts`; `e2e/public-documentation.spec.ts:163-170` |
| W-3 | Any path with `?verifyEmail=<t>` or `?resetPassword=<t>` | Auth screen before every other gate (`app.tsx:624-625`); server links target `/` (`apps/api/src/app.ts:1823`, `:1833`) | SHELL | `app.test.tsx` (verification and reset flows); `e2e/account-recovery.spec.ts` |
| W-4 | Any non-auth path while signed out | `/login?next=<encoded path, query, fragment>` (`app.tsx:636-642`) | SHELL | `app.test.tsx:1975-1985` (`/settings?page=security`); `e2e/public-documentation.spec.ts:179-184` |
| W-5 | `/login?next=<value>` | Same-origin local path only; rejects `//`, backslash, control characters, `/`, and auth paths, falling back to `/today` (`auth-navigation.ts:8-27`) | SHELL | `public-site/auth-navigation.test.ts`; `public-site/login-destination.test.tsx` |
| W-6 | `/setup` | Standalone flow; unfinished accounts are redirected here from any shell path (`app.tsx:668`, `app.tsx:681`) | SHELL | `app.test.tsx:2415`; `e2e/product.spec.ts:467` |
| W-7 | `/downloads` | Standalone downloads page, no session (`app.tsx:562`) | PUB | `app.test.tsx:1987`; `e2e/desktop-downloads.spec.ts` |
| W-8 | `/dev/errors` | Development-only error page preview (`app.tsx:570`) | SHELL | `e2e/error-pages.spec.ts` |
| W-9 | `/today` | Web Today (`app.tsx:1812`); opens a task in an in-memory editor with no URL (`app.tsx:2847`) | TODAY | `app.test.tsx`; `e2e/product.spec.ts` |
| W-10 | `/calendar`, `/calendar/review` | Web Calendar; `/calendar/review` redirects to `/calendar?review=<id or open>` (`app.tsx:1825`, `:1829`, `:1729-1744`). Accepted params include `view`, `date`, `event`, `follow`, `weekends` | CAL | `app.test.tsx:6257-6262` |
| W-11 | `/tasks`, `/reminders`, `/mail`, `/mail/review` | Web Tasks, Reminders, Mail; `/mail/review` redirects like W-10 (`app.tsx:1830`, `:1840`, `:1850-1851`) | TASKS | `app.test.tsx:5460`; `features/mail/stewardship-page.test.tsx` |
| W-12 | `/finances/*` | Switch on the first segment (`features/finances/workspace-page.tsx`): chat, automations, activity, spending, accounts, plan, cashflow/subscriptions, review (and `review/legacy`), reviews/`<id>`, setup, wealth, transactions, overview and empty. Redirects: `budgets` to `/finances/plan`, `profile` to setup, `imports` to `transactions?import=1`, `health` to `transactions?checks=1&financeTask=correct`, unknown to `/finances` | FIN | `app.test.tsx:5728`, `:5946`, `:6035`; `features/finances/workspace-page.test.tsx` |
| W-13 | `/finances/review/*`, `/finances/profile` | Matched before `/finances/*` (`app.tsx:1869-1870`): review items become `/finances?review=<finance-review|finance-contextual|finance-action>:<id>`; profile goes to `/settings?page=finances#guidance` | FIN | `app.test.tsx:5762`, `:6035` |
| W-14 | `/{calendar,mail,tasks,finances}/decisions` | Demo decisions or `?review=open` (see B-4) | TODAY | `e2e/product.spec.ts:356` |
| W-15 | `/{calendar,mail,tasks,finances}/messages` | Redirect to `/messages?workspace=<w>` keeping query and fragment (`app.tsx:1883-1886`, `:1914-1918`) | TODAY | `app.test.tsx:3567-3570` (tasks only); `e2e/workspace-search.spec.ts` (mail); Expo host redirects all four itself, fragment not kept (`app/{w}/messages.tsx`, `app-tests/messages-aliases.test.tsx`, NOH-157) |
| W-16 | `/messages` | Demo or account conversation (`app.tsx:1889`) | TODAY | `app.test.tsx:3208`; `e2e/texting-conversation.spec.ts` |
| W-17 | `/reviews` | Demo decisions, otherwise `/settings?page=profile` (`app.tsx:1857-1866`) | TODAY | `app.test.tsx:5510` ("hides the former global Reviews page") |
| W-18 | `/automations` | `/settings?page=security&subpage=workspace-access` (`app.tsx:1852`) | SET | gap |
| W-19 | `/activity`, `/goals`, `/motives` | `/settings?page=<page>[&subpage=<child>]` directly, keeping other keys and the fragment (NOH-158) (`app.tsx:1856`, `:1867-1868`, `:1921-1925`) | SET | `app.test.tsx:8503`, `:10483` |
| W-20 | `/settings` | Canonicalizes `?section=` to `?page=` and `?subpage=`, preserving other keys and the fragment (`app.tsx:6176-6192`; `features/settings/settings-routes.ts`) | SET | `features/settings/settings-routes.test.ts`; `app.test.tsx:5588` |
| W-21 | `/settings?section=mail&reviewRule=<id>` | `/settings?page=mail&review=mail-rule:<id>` (`app.tsx:6186`) | SET | `app.test.tsx` (mail rule review); `e2e/product.spec.ts:361-371` |
| W-22 | `/settings?section=reviews` | `/reviews` with remaining query (`app.tsx:6194-6199`) | SET | gap |
| W-23 | `/settings?section=wallpaper` (browser), `pet`, `notifications` (browser), `invitations` without permission | `/settings?page=appearance`, `/settings?page=desktop`, `/settings?page=profile` (`app.tsx:6201-6208`) | SET | gap for the three browser-only redirects |
| W-24 | Any other path | `/today` (`app.tsx:1900`); the same wildcard receives every Expo-only path on the Vite release | CONV | gap: no test enumerates wildcard destinations |
| W-25 | `/calendar?review=…`, `/mail?review=…`, `/tasks?review=…`, `/finances?review=…` | Review overlay opened by the workspace page (`apps/web/src/features/reviews/flow.tsx:78`) | TODAY | `e2e/product.spec.ts:407`; `app.test.tsx:5762` |

## D. Reverse links: URLs other code emits

| ID | Producer (file:line) | URL shape | Local result | Owner | Verification |
| --- | --- | --- | --- | --- | --- |
| D-1 | Workspace search (`apps/api/src/workspace-search/sources.ts:51`) | `/tasks?task=<id>`, `/reminders?reminder=<id>` | Expo (A-T3) | TASKS | `tasks/web-route.test.ts` |
| D-2 | Workspace search (`sources.ts:63`, `:73`) | `/tasks?list=<id>[&archive=list]`, `/tasks?project=<id>[&archive=project]` | Expo, with or without `archive` (A-T6) | TASKS | `tasks/web-route.test.ts`; `navigation/dispatch.test.ts` |
| D-3 | Workspace search (`sources.ts:27`) | `/calendar?follow=0&date=<d>&event=<id>` | Expo (A-C7) | CAL | `navigation/dispatch.test.ts` |
| D-4 | Workspace search (`sources.ts:96`, `:108`) | `/mail?view=all&thread=<id>`, `/mail?mailbox=<id>` | `view=all` Web; mailbox Expo (A-M5, A-M2) | MAIL | gap for `view=all` |
| D-5 | Workspace search (`sources.ts:121`, `:131`, `:37`, `:86`) | `/finances/transactions?transactionId=<id>`, `/finances/accounts`, `/settings?section=calendar`, `/settings?section=mail&reviewRule=<id>` | Transaction link Web (A-F8); accounts Expo; settings Web | FIN | gap for the transaction link |
| D-6 | Apple association file (`apps/web/public/.well-known/apple-app-site-association`) | `/tasks?task=`, `/reminders?reminder=`, `/finances/transactions?transactionId=`, `/calendar?event=`, `/mail?thread=`, `/plaid/return` | Browser keeps the web URL; iPhone maps through `apps/mobile/src/features/links/parse.ts:22-50` | IOS | `features/links/parse.test.ts`; `deploy/mac-mini/public-nginx.test.mjs` (serves the file as JSON) |
| D-7 | Native link intent (`apps/mobile/src/app/+native-intent.ts:5`, `features/links/intent.ts:10-16`) | Any https URL on the app origin; queued in `pending.ts` and opened by `opener.tsx:19-32` after sign-in; custom-scheme paths keep router handling | n/a on web | IOS | `features/links/opener.test.tsx` |
| D-8 | Push (`apps/api/src/native-push-service.ts:209`, `:233`, `:253`, `:275`) | `/finances/review?contextualQuestion=<id>`, `?case=<id>`, `?approval=<id>`, `/finances/review`, `/finances/activity` | Web through W-12 and W-13 | IOS | gap: no test follows these through the web redirect |
| D-9 | Review projections (`apps/api/src/mail-review-projection.ts:87`, `:116`, `:140`; `calendar-review-projection.ts:6`; `task-review-projection.ts:6`) | `/mail/review`, `/mail/review?question=<id>`, `/settings?section=mail&reviewRule=<id>`, `/calendar`, `/tasks` | Web redirect then page | TODAY | `app.test.tsx` redirect cases; gap for `?question=` |
| D-10 | Finance work (`apps/api/src/finance/work-resolver.ts:59`, `:366`; `finance-sms-acknowledgement.ts:162`; `finance-status-service.ts:1069-1080`; `finance-period-review-service.ts:298`) | `/finances/review?contextualQuestion=<id>`, `/finances?review=open`, `/finances/accounts`, `/finances`, `/finances/reviews` | Web or Expo per A-F | FIN | `app.test.tsx:5762` |
| D-11 | Assistant and notices (`apps/api/src/assistant-service.ts:340-343`; `mail-managed-notices.ts:160`; `today-dashboard-notices.ts`) | `/settings?section=workspace-access`, `/reviews`, `/settings?section=connections`, `/today`, `/mail/decisions` | Web redirects; `/reviews`, `/today`, `/mail/decisions` Expo | TODAY | `apps/api/src/mail-managed-notices.ts` tests; gap for the redirect chain |
| D-12 | Connector callbacks (`apps/api/src/app.ts:452`, `:485`, `:1089`, `:1188`; `connector-service.ts:3669-3672`; `x-bookmarks-service.ts:233`) | Return to `/setup` or `/settings?section=connections` | Web (W-6, W-20) | SHELL | `app.test.tsx` connector flows; gap for an Expo-host return |
| D-13 | Email links (`apps/api/src/app.ts:1823`, `:1833`) | `/?verifyEmail=<t>`, `/?resetPassword=<t>` | Web (W-3) | SHELL | `e2e/account-recovery.spec.ts` |
| D-14 | Notification providers (`apps/mobile/src/features/notifications/provider.ios.tsx:177`) | `/task-editor?<target>` inside the app | iPhone only | IOS | gap: no simulator test |
| D-15 | Today and list openers (`briefing/today.tsx:178-184`, `tasks/task-list.tsx:293-303`, `briefing/weekly-check-in.tsx:37`, `search/destinations.ts:59-61`) | `/task-editor?id=<id>&kind=task|reminder[&readOnly=0|1][&deleted=0|1]` | Expo (B-5) | TASKS | `e2e/expo-workstation.spec.ts:79-82` |

## E. Desktop (Tauri and macOS) entries

| ID | Entry (file:line) | Shape | Behavior | Owner | Verification |
| --- | --- | --- | --- | --- | --- |
| E-1 | `nohmi://open?path=<route>` (`apps/desktop/src-tauri/src/lifecycle.rs:74-83`) | Route must pass `safe_route`: starts with `/today`, `/tasks`, `/reminders`, `/calendar`, `/settings`, `/finances`, `/mail`, `/goals`, `/motives`; rejects `\`, `#`, line breaks, `..` (`lifecycle.rs:51-72`) | Web handler calls `navigate(path)` (`apps/web/src/features/desktop/events.ts:31`). `/messages`, `/reviews`, `/setup`, `/downloads` and native-style paths cannot be opened this way | MAC | Rust tests `lifecycle.rs:393-394` |
| E-2 | `nohmi://join?url=&serverUrl=&accountId=` | Non-route action | Deferred until an account exists (`lifecycle.rs:97-107`) | MAC | gap: no migration-specific check |
| E-3 | Tray and menu (`lifecycle.rs` `DESKTOP_SETTINGS_ROUTE`, `RITUAL_SETTINGS_ROUTE`) | `/settings?page=desktop`, `/settings?page=rituals` | Canonical (NOH-158) | MAC | `lifecycle.rs` `tray_settings_routes_are_canonical_and_safe` |
| E-4 | Pet (`apps/desktop/macos/Sources/PersonalOsNative/PetScene.swift`) | `/settings?page=pet`, `/today` | Canonical (NOH-158); browser-only redirect rules do not apply inside Tauri (W-23) | MAC | gap: no Swift test for the pet menu path |
| E-5 | Notifications (`Notifications.swift:549`, `:655`, `:691`; `Models.swift:289`, `:299`, `:317`; `coordinator.rs:500`, `:508`) | `/mail?thread=<id>`, `/mail`, `/tasks`, `/reminders`, `/calendar`, `/today`; `Bridge.swift:323` requires the `/mail` prefix | Expo for `/mail?thread` (A-M2) | MAC | `apps/desktop/macos/Tests/PersonalOsNativeTests/NativeTests.swift` |
| E-6 | Widgets (`apps/desktop/macos/Widgets/PersonalOsWidgets.swift:56-61`, `:193`, `:241-323`) | `nohmi://open?path=` with `/today`, `/tasks`, `/reminders`, `/calendar`, `/finances`, `/mail` | Same as E-1 | MAC | `pnpm test:native` (Swift); gap for a candidate Expo build |
| E-7 | Tauri build config (`apps/desktop/src-tauri/tauri.conf.json:7-10`) | `beforeBuildCommand` runs the Vite web build; `frontendDist` is `apps/web/dist`; `devUrl` is Vite on 5173 | Release remains Vite | MAC | `.github/workflows/ci.yml:372-375` builds it |
| E-8 | Expo desktop demo (`apps/desktop/src-tauri/tauri.expo-demo.conf.json`; `apps/desktop/scripts/build-expo-demo.mjs`) | Separate identifier and scheme `personal-os-demo`; `frontendDist` is `apps/mobile/dist`; sets `PERSONAL_OS_EXPO_DESKTOP=1` so the Expo worker is not generated (`apps/mobile/scripts/export-app.mjs:54`) | Local-only candidate | MAC | gap: no automated launch check |
| E-9 | Desktop overlays and web-root (`apps/web/src/web-root.tsx`; `features/desktop/*`) | Rendered inside both hosts; `__TAURI_INTERNALS__` suppresses worker registration | Both hosts | MAC | `apps/web/src/web-root.test.tsx`; `apps/web/src/expo-host.test.tsx` |

## F. Service workers and public outputs

| ID | Artifact (source) | Produced by | In Expo export | Owner | Verification |
| --- | --- | --- | --- | --- | --- |
| F-1 | `sw.js`, `workbox-*.js`: precache, `navigateFallback: /index.html`, denylist `/previews/` and `/(about|docs|privacy|terms|data-use|sms|support)`, `NetworkOnly` for `/v1/` (`apps/web/vite.config.ts` VitePWA block); registered at `apps/web/src/main.tsx:9-12`; gitignored (`.gitignore:26-27`) | Vite | No; the sync step skips them (`apps/mobile/scripts/sync-web-public.mjs`) | PWA | `e2e/check-expo-pwa.mjs` covers the Expo worker only; Vite worker gap |
| F-2 | `expo-sw.js` (`apps/mobile/web-host/expo-service-worker.js`): shell allowlist precache, network-first navigation with `offline.html`, excludes `/v1`, `/mcp`, `/health`, `/.well-known`, and the public document roots, and OAuth/token queries (lines 33-39). Does not exclude `/previews/` | `export-app.mjs` `addExportPwa` | Yes; generated per export | PWA | `pnpm test:expo-pwa` (`e2e/check-expo-pwa.mjs`) |
| F-3 | Old-worker upgrade: a Vite-installed `/sw.js` controlling an origin later served by Expo, and the reverse | Vite dev middleware clears `/sw.js`; the Expo host retires only `/expo-sw.js` in development (`apps/web/src/expo-host.tsx:10-27`) | n/a | PWA | gap: no production upgrade test (plan stage 5) |
| F-4 | `manifest.webmanifest` / `apps/web/pwa-manifest.json`: `start_url: /today` | Vite PWA; Expo copies the same file (`export-app.mjs:15`) | Yes | PWA | `e2e/check-expo-pwa.mjs` |
| F-5 | `offline.html`, `register-pwa.js` | Expo export only | Yes | PWA | `e2e/check-expo-pwa.mjs` |
| F-6 | Public documents: `/about`, `/docs`, `/docs/{today,mail,tasks,calendar,finances,agents}`, `/privacy`, `/terms`, `/data-use`, `/sms`, `/support` (HTML in `apps/web/content/public`; rendered by `apps/web/scripts/generate-public-documents.tsx` into gitignored `apps/web/public/<slug>/index.html`; stylesheet link rewritten in `vite.config.ts` `generateBundle`) | Vite build plus generator | Yes; `export:web` runs the generator with `--export`, linking the export's own stylesheets (NOH-159) | PUB | `e2e/public-documentation.spec.ts:40`, `:83`; `deploy/mac-mini/public-nginx.test.mjs` (directory redirect); `e2e/compare-static-output.ts` with `e2e/fixtures/static-output-responses.json` (NOH-159) |
| F-7 | Landing prerender: `.public-site/landing.fragment` injected into `index.html` (`vite.config.ts` `transformIndexHtml`) | Vite build plus generator | Yes; `--export` fills the empty root and adds the landing metadata from `apps/web/index.html` (NOH-159) | PUB | `e2e/public-documentation.spec.ts:17`; `e2e/compare-static-output.ts` with `e2e/fixtures/static-output-responses.json` (NOH-159) |
| F-8 | Agent skill files at `/skills/nohmi-setup/v<version>/…` (copied by `agentSkillSitePlugin` in `vite.config.ts`; version from `packages/domain/src/personal-os-setup-release.json`; nginx caches `/skills/` immutably at `deploy/nginx.conf:32-35`) | Vite plugin | Yes; `--export` copies the versioned tree (NOH-159) | PUB | `e2e/compare-static-output.ts` with `e2e/fixtures/static-output-responses.json` (NOH-159) |
| F-9 | `/previews/tasks/*` (landing demo; built by `apps/mobile/scripts/build-task-preview.mjs`, gitignored `.gitignore:65`, referenced at `public-site/premiere-tasks.tsx:26`) | `pnpm public:generate` and `sync-web-public` | Yes (copied, not in `webOnly`) | PUB | gap |
| F-10 | `/.well-known/apple-app-site-association` (`apps/web/public/.well-known/…`; `deploy/nginx.conf:21-25` serves JSON with `no-cache`) | Static copy | Yes (copied) | IOS | `deploy/mac-mini/public-nginx.test.mjs:102-108` |
| F-11 | Icons, wordmark, brand and device imagery (`apps/web/public/*`, `public/brand/**`) | Static copy | Yes; the Expo worker precaches matching extensions (`export-app.mjs:25-31`) | PWA | `e2e/check-expo-pwa.mjs` |
| F-12 | Hashed bundles: Vite emits `/assets/*` (immutable at `deploy/nginx.conf:27-30`); Expo emits `/_expo/static/**` and `/assets/**` with a different cache contract | Vite or Expo | Expo only | REL | contract and export host serve `/_expo/` immutably with real 404s; production nginx gap recorded in `static-output.ts` `productionGaps` for NOH-164 |
| F-13 | SPA fallback: `try_files $uri $uri/ /index.html` (`deploy/nginx.conf:37-40`), `/health/live` (`:13-17`) | nginx | Applies to either artifact | REL | `deploy/mac-mini/public-nginx.test.mjs` |
| F-14 | Unknown static paths: nginx falls back to `index.html` for any extensionless path; `e2e/check-expo-pwa.mjs` returns 404 for any path with an extension | nginx or test server | n/a | PUB | contract `resolveStaticResponse` returns 404 for a missing extensioned path (export host and fixture); production nginx gap recorded for NOH-164 |

## G. Build, test and release consumers

| ID | Consumer (file:line) | Current dependency | Owner | Verification or disposition |
| --- | --- | --- | --- | --- |
| G-1 | `Dockerfile:29`, `:55-57` | `pnpm --filter @personal-os/web build`; nginx image copies `apps/web/dist` | REL | Disposition: Vite until package 26; `compose.yaml:88-93` and `deploy/mac-mini/compose.mjs:3`, `:114` consume the `web` target |
| G-2 | `deploy/nginx.conf`, `deploy/mac-mini/gateway.conf:12-24` | Artifact layout (`assets/`, `skills/`, directory indexes, `.well-known`) | REL | `deploy/mac-mini/public-nginx.test.mjs` |
| G-3 | `.github/workflows/ci.yml:262-301` | Browser acceptance runs `pnpm test:e2e` against the Vite renderer, 6 shards on desktop and mobile Chromium | REL | Disposition: package 02 adds the export-host fixture; package 27 runs both |
| G-4 | `.github/workflows/ci.yml:335-375` | Desktop job builds the Vite web app, then `tauri build --debug --no-bundle` | MAC | Disposition: moves with package 23 and 26 |
| G-5 | `.github/workflows/release.yml:82`, `:102-120` | macOS DMG: Vite web build, then Tauri signing and notarization | MAC | Disposition: package 23 then 31 |
| G-6 | `.github/workflows/release-windows.yml:24`, `:41` | Windows NSIS installer: Vite web build; `workflow_dispatch` only; deferred platform | REL | See "Windows workflow disposition" below |
| G-7 | `.github/scripts/ci-scope.mjs:296-299` | `@personal-os/web` changes select browser, desktop and container jobs | REL | `.github/scripts/ci-scope.test.mjs` |
| G-8 | `playwright.config.ts:21`, `:31`; `e2e/renderer.ts`; `e2e/serve.ts` | `PERSONAL_OS_E2E_RENDERER` selects `vite` (ports 5174/8797) or `expo` (5194/8817) | REL | `pnpm test:e2e:expo` runs only `e2e/expo-workstation.spec.ts` |
| G-9 | `package.json` scripts: `test:expo-routes`, `test:expo-web-host`, `test:expo-pwa`, `test:e2e:expo`; `.codex/scripts/environment.sh:111-112` | Focused migration checks; `check:repo` includes `test:expo-web-host` | REL | `pnpm test:expo-routes`: 38 passed at this SHA |
| G-10 | `apps/mobile/web-host/*` (`resolve.cjs`, `import-meta-env.cjs`, `font-urls.mjs`, `dev-proxy.cjs`, `postcss.config.mjs`) and `apps/mobile/scripts/sync-web-public.mjs` | Metro bridge into `apps/web` | REL | `apps/mobile/web-host/web-host.test.mjs` |
| G-11 | `apps/web/package.json` exports (`./expo-host`, `./dashboard-ui`, `./message-markdown`) and `scripts/check-import-boundaries.mjs` | App-to-app bridge consumed by Expo | CONV | `scripts/check-import-boundaries.test.mjs` |
| G-12 | `apps/mobile/app.json` (`scheme: personal-os`), `apps/mobile/app.config.ts` (associated domains from `EXPO_PUBLIC_APP_URL`), `apps/mobile/scripts/ios-build.mjs`, `release-environment.mjs` | iPhone link scheme and entitlements | IOS | `apps/mobile/scripts/release-environment.test.mjs` |
| G-13 | `turbo.json:9`, `:14`; root `build` filter excludes only desktop (`package.json:17`) | `@personal-os/web#build` and `@personal-os/mobile#build` both run in `pnpm build` | REL | Disposition: package 26 |
| G-14 | `scripts/check-public-brand-contract.mjs:16` | Scans `apps/web/dist` and `apps/mobile/dist` | REL | `scripts/check-public-brand-contract.test.mjs` |
| G-15 | `.codex/scripts/worktree-runtime.test.mjs:147-166` | Asserts the Vite proxy config for `/health`, `/v1`, `/mcp` | REL | Disposition: retire with Vite at package 32 |

## H. Open migration work (as of this snapshot)

| ID | PR | State | Paths that matter here | Owner | Disposition |
| --- | --- | --- | --- | --- | --- |
| H-1 | [453](https://github.com/coopersully/personal-os/pull/453) Expo platform migration integration (NOH-140) | Draft, base `main` | `Dockerfile`, package manifests, `scripts/check-import-boundaries.mjs`, and both migration documents this inventory edits | CONV | Integration base. This inventory lands into it; expect text conflicts in `docs/engineering/expo-web-migration.md` |
| H-2 | [450](https://github.com/coopersully/personal-os/pull/450) landing page and manifesto (NOH-172) | Open | `apps/web/content/public/manifesto.html`, `vite.config.ts`, `apps/mobile/scripts/sync-web-public.mjs`, `apps/mobile/web-host/expo-service-worker.js`, `e2e/public-documentation.spec.ts`, `deploy/mac-mini/public-nginx.test.mjs`, brand device images | PUB | Adds a public document route and edits the Expo worker allowlist; re-run F-2 and F-6 rows after it merges |
| H-3 | [451](https://github.com/coopersully/personal-os/pull/451) one-page guide and site performance (NOH-176) | Open, stacked on 450 | `apps/web/content/public/docs*.html`, `guide.js`, `guide-pages.ts`, `generate-public-documents.tsx`, `robots.txt`, `sitemap.xml`, `brand/og.jpg`, `apps/web/index.html`, `app.tsx` | PUB | Changes the `docs/*` set and adds `robots.txt` and `sitemap.xml` as public outputs; update F-6 and add rows when it merges |
| H-4 | [426](https://github.com/coopersully/personal-os/pull/426) Expo web target (COO-277) | Draft, last updated November 25 | Files it lists already exist on the base through later merges (for example #427) | CONV | Treat as stale; do not rebase for the migration. Close or retarget outside this inventory |
| H-5 | [421](https://github.com/coopersully/personal-os/pull/421) and [420](https://github.com/coopersully/personal-os/pull/420) Memory screens | Open, behind main | `apps/web/src/features/settings/settings-routes.ts`, `apps/mobile/src/app/memory.tsx` | SET | Add a Settings memory subpage; update W-20 and B-9 on merge |
| H-6 | [345](https://github.com/coopersully/personal-os/pull/345) active reminders; [243](https://github.com/coopersully/personal-os/pull/243) Today refinements | Open, large and old | 345 adds `apps/web/public/sounds/active-cards/*` and edits `tauri.conf.json`, `lifecycle.rs`; 243 edits `Dockerfile`, `release*.yml`, `tauri.conf.json`, `app.tsx`, `vite.config.ts` | CONV | Both predate this base; a rebase will touch release files in G-1 to G-6. 345 adds a public static directory for F-11 |
| H-7 | Dependabot [429](https://github.com/coopersully/personal-os/pull/429) (Vite), [187](https://github.com/coopersully/personal-os/pull/187) (react-dom), [145](https://github.com/coopersully/personal-os/pull/145) (react), [181](https://github.com/coopersully/personal-os/pull/181) (vitest) | Open | Lockfile and manifests | REL | The web/Expo React version split (19.2 versus 19.3) is a package 26 prerequisite; do not merge these ad hoc |
| H-8 | [452](https://github.com/coopersully/personal-os/pull/452), [366](https://github.com/coopersully/personal-os/pull/366), [362](https://github.com/coopersully/personal-os/pull/362), [139](https://github.com/coopersully/personal-os/pull/139), [109](https://github.com/coopersully/personal-os/pull/109), [424](https://github.com/coopersully/personal-os/pull/424) | Open | API, finance, release-receipt, contributor and documentation changes | none | No route, artifact or build-consumer overlap found; no migration row |

## Windows workflow disposition

`.github/workflows/release-windows.yml` is manual (`workflow_dispatch` only) and builds the Vite
output at line 24, then an NSIS installer from `apps/desktop`. The migration scope defers the Windows
build, and no other workflow, document or script calls it. It is the last consumer, apart from
macOS release, that needs `apps/web/dist` and the Vite builder.

- Through package 26: leave it unchanged and record it as a known Vite consumer. Do not repoint it at the Expo export.
- Package 26 owns the written disposition. Package 32 and the retirement audit cannot remove the Vite production builder while this workflow still builds from it, so one of two outcomes must be decided with explicit approval: retire the workflow, or keep a minimal Vite build for it.
- Decision owner: Cooper (platform scope). This inventory does not make the choice.

## Findings that block or reshape later packages

1. **Task detail return drops the task on Vite.** `/task-editor` is Expo-only, so the sign-in return from Today through `/task-editor?…` reaches the wildcard and lands on Today on any Vite-served build. The Expo host returns correctly. See the trace in [expo-web-migration.md](expo-web-migration.md#today-to-task-detail-and-sign-in-return-trace). Owner: TASKS with SHELL.
2. **No test sends an Expo detail path through sign-in.** Only `/settings?page=security` is covered (`app.test.tsx:1975`). Owner: SHELL.
3. **`/finances/assistant` is Expo-owned but has no Vite destination** (A-F5). Owner: FIN.
4. **Server-emitted links hit fallbacks.** `calendar?follow=0&…` (D-3), `mail?view=all&thread=…` (D-4) and `finances/transactions?transactionId=…` (D-5) always render the web UI. Each needs an explicit Expo destination or a recorded keep-on-web decision. Owners: CAL, MAIL, FIN. Tasks archive links (D-2) are Expo-owned since NOH-148.
5. **Public outputs have no Expo source** (F-6 to F-8): documents, landing prerender and agent skill files exist only in the Vite build. Owner: PUB.
6. **Cache headers differ** between Vite `/assets/` and Expo `/_expo/static/` (F-12). Owner: REL.
7. **The Expo worker's exclusion list omits `/previews/`** that the Vite worker denies (F-1, F-2). Navigation falls through to the network, but the contract differs. Owner: PWA.
8. **Desktop deep links cannot open** `/messages`, `/reviews`, `/setup`, `/downloads` or native-style detail paths (E-1). Package 23 must decide whether the allowlist grows.
9. **Windows workflow** needs an explicit retire-or-keep decision before package 32.

## Row counts by owner

Counts include every row in sections A to H, assigned to the owner shown in that row's Owner column.

| Owner | Rows |
| --- | --- |
| TASKS | 17 |
| CAL | 10 |
| MAIL | 6 |
| FIN | 13 |
| SHELL | 11 |
| TODAY | 13 |
| SET | 8 |
| PUB | 8 |
| PWA | 6 |
| MAC | 11 |
| IOS | 6 |
| CONV | 5 |
| REL | 14 |
| none (no overlap) | 1 |
| **Total** | **129** |
