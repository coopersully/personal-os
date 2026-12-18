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
| A-T7 | `?review=open` or `?review=<item>`, alone or beside other keys; any other key outside the allowlist | Review links: alias to `/tasks/decisions` (I-1, package 19). Other keys: Web | Web Tasks review overlay (`features/reviews/flow.tsx:78`) | TASKS | `navigation/dispatch.test.ts`; `tasks/web-route.test.ts` (guard still false) |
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
| A-C3 | Bare `/calendar`, or only `date`/`follow`/`weekends` | Expo (I-4): the default layout follows the account's view preference, else week on a wide viewport and day at 560 px or narrower; the address is not rewritten | Web Calendar (default layout) | CAL | `calendar/web-route.test.ts`; `calendar/browser-route-screen.test.tsx` |
| A-C4 | `?view=week`, `?view=month` | Expo (I-4): DOM week and month grids with page keys, drag and Alt+arrow moves | Web Calendar | CAL | `calendar/web-route.test.ts`; `calendar/grid.web.test.tsx`; round trip in `calendar/browser-route.test.ts` |
| A-C5 | Unmodeled keys (`series`, `layout`, …) and `review` | `review`: alias to `/calendar/decisions` (I-1, package 19). Unmodeled keys: Web | Web Calendar | CAL | `navigation/dispatch.test.ts`; `calendar/web-route.test.ts` |
| A-C6 | Impossible date (`2026-02-30`, `2027-02-29`), unknown `view`, malformed event id, `follow`/`weekends` other than `0`/`1`, repeated keys | Recovery to `/calendar` with a notice (shared contract), then Expo's default layout | Web Calendar | CAL | `calendar/web-route.test.ts`; `calendar/browser-route.test.ts` |
| A-C7 | Server search link `/calendar?follow=0&date=<d>&event=<id>` (`apps/api/src/workspace-search/sources.ts:27`) | Reordered to canonical, then Expo; closing opens the grid at `<d>` without following now | Web Calendar | CAL | `navigation/dispatch.test.ts`; `calendar/browser-route.test.ts` |

### A-M. Mail guard (`mail/web-route.ts`)

| ID | URL shape | Local result | Vite release | Owner | Verification |
| --- | --- | --- | --- | --- | --- |
| A-M1 | `/mail`; `?q=<=200 chars>`; `?unread=1`; `?view=drafts|sent|starred|snoozed`; `?compose=new` (with or without `thread`); `?thread=<id>&compose=reply` (NOH-153) | Expo | Web Mail | MAIL | `mail/web-route.test.ts` |
| A-M2 | `?thread=<id>&account=<id>`, `?mailbox=<id>`; repeated `account` allowed | Expo | Web Mail | MAIL | `mail/web-route.test.ts` (single account); repeated `account` gap |
| A-M3 | `?layout=desktop`, `?compose=reply` without `thread`, malformed id, `?view=starred&unread=1`, `?view=snoozed&mailbox=<id>`, repeated `view`, `?unread=0` | Web | Web Mail | MAIL | `mail/web-route.test.ts` |
| A-M4 | `q` longer than 200 characters; `view=drafts` with `thread` or `mailbox` | Long search: Web. Drafts with a conversation or mailbox: Expo since NOH-163 (drafts list beside the open conversation; the mailbox is ignored, as the web reader does) | Web Mail | MAIL | `mail/web-route.test.ts`; `mail/browser-workspace.test.tsx` (draft conversations) |
| A-M5 | Server search `?view=all&thread=<id>` (`sources.ts:96`); `?view=questions` (`apps/api/src/mail-stewardship-service.ts:1706`); `?view=lists\|setup\|decisions`; the web reader's `?managed=lists\|setup\|decisions`; `?review=<id>` | Expo: canonicalization, then the aliases in I-1 (package 19) | Web Mail; `view=…` draws the inbox, `managed=…` the managed page | MAIL | `navigation/dispatch.test.ts`; `features/decisions/item-review.test.tsx` |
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
| A-F8 | `/finances/transactions` (ledger and its filters, NOH-155), `/cashflow`, `/subscriptions`, `/wealth`, `/automations`, `/activity`, `/setup`, `/review`, `/reviews/<id>`, `/budgets`, `/imports`, `/health` | Expo for the ledger shapes in I-1; the rest per I-1 | See W-12 | FIN | `finances/ledger-url.test.ts`, `finances/ledger.test.tsx`, `finances/web-route.test.ts`, `navigation/dispatch.test.ts` (ledger); the rest gap |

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
| B-9 | Native-only screens with no browser owner: `/sign-in`, `/profile`, `/monitoring`, `/mail/{chat,compose,mailboxes,review}`, `/finances/{manage,money,planning}`. On web these fall to the compatibility router. Settings moved in NOH-158: on the Expo host `/settings?page=…` renders the iPhone Settings screens (`app/settings/index.web.tsx`), a `/settings/*` screen address with a canonical form is replaced by it (`/settings/profile`, `/settings/agents/access`, `/settings/mail/rule?id=`, `/memory`), and the rest (`friends`, `workspace-tour`, `guidance`, record editors) are Expo screen addresses; `/settings/notifications/*` and `/settings/widgets` stay iPhone-only | Vite: `/settings` is Web; deeper paths hit the wildcard | SET | Browser: `navigation/dispatch.test.ts` ("Settings (NOH-158)"); `features/settings/web-page.test.tsx`. iPhone: `nativeDestination` maps every canonical Settings section to its native screen (`navigation/destinations.test.ts`); `desktop`, `pet` and `wallpaper` have none; search keeps record screens for Settings links (`search/destinations.test.ts`) |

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
| W-18 | `/automations` | `/settings?page=security&subpage=workspace-access` (`app.tsx:1852`); the Expo host canonicalizes the same way, then renders Workspace access | SET | `navigation/dispatch.test.ts` ("Settings (NOH-158)") |
| W-19 | `/activity`, `/goals`, `/motives` | `/settings?page=<page>[&subpage=<child>]` directly, keeping other keys and the fragment (NOH-158) (`app.tsx:1856`, `:1867-1868`, `:1921-1925`); on the Expo host the bare paths canonicalize and Expo renders them (a query is unmodeled and stays on web) | SET | `app.test.tsx:8503`, `:10483`; `navigation/dispatch.test.ts` |
| W-20 | `/settings` | Canonicalizes `?section=` to `?page=` and `?subpage=`, preserving other keys and the fragment (`app.tsx:6176-6192`; `features/settings/settings-routes.ts`). Expo host: the shared contract canonicalizes first, then Expo renders every page and subpage in I-3's list; an extra key is unmodeled and stays on web | SET | `features/settings/settings-routes.test.ts`; `app.test.tsx:5588`; `navigation/dispatch.test.ts`; `app-tests/web-layout.test.tsx` (entry) |
| W-21 | `/settings?section=mail&reviewRule=<id>` | `/settings?page=mail&review=mail-rule:<id>` (`app.tsx:6186`); Expo renders that rule's screen | SET | `app.test.tsx` (mail rule review); `e2e/product.spec.ts:361-371`; `navigation/dispatch.test.ts`; `features/settings/web-page.test.tsx` |
| W-22 | `/settings?section=reviews` | `/reviews` with remaining query (`app.tsx:6194-6199`); the shared contract does the same on the Expo host (no other key) | SET | `navigation/dispatch.test.ts` |
| W-23 | `/settings?section=wallpaper` (browser), `pet` and `notifications` (browser), `invitations` without permission | `/settings?page=profile`, `/settings?page=desktop`, `/settings?page=profile` (`app.tsx:6201-6208`). Expo host: wallpaper, pet, notifications and desktop stay on the web page, which applies these; Expo sends Invitations without permission to Profile itself, and opens Profile for `?page=appearance`, which the web page has no page for | SET | `navigation/dispatch.test.ts`; `features/settings/web-page.test.tsx` (invitations, appearance); gap for the browser-only web redirects |
| W-24 | Any other path | `/today` (`app.tsx:1900`); the same wildcard receives every Expo-only path on the Vite release | CONV | gap: no test enumerates wildcard destinations |
| W-25 | `/calendar?review=…`, `/mail?review=…`, `/tasks?review=…`, `/finances?review=…` | Review overlay opened by the workspace page (`apps/web/src/features/reviews/flow.tsx:78`) | TODAY | `e2e/product.spec.ts:407`; `app.test.tsx:5762` |

## D. Reverse links: URLs other code emits

| ID | Producer (file:line) | URL shape | Local result | Owner | Verification |
| --- | --- | --- | --- | --- | --- |
| D-1 | Workspace search (`apps/api/src/workspace-search/sources.ts:51`) | `/tasks?task=<id>`, `/reminders?reminder=<id>` | Expo (A-T3) | TASKS | `tasks/web-route.test.ts` |
| D-2 | Workspace search (`sources.ts:63`, `:73`) | `/tasks?list=<id>[&archive=list]`, `/tasks?project=<id>[&archive=project]` | Expo, with or without `archive` (A-T6) | TASKS | `tasks/web-route.test.ts`; `navigation/dispatch.test.ts` |
| D-3 | Workspace search (`sources.ts:27`) | `/calendar?follow=0&date=<d>&event=<id>` | Expo (A-C7) | CAL | `navigation/dispatch.test.ts` |
| D-4 | Workspace search (`sources.ts:96`, `:108`) | `/mail?view=all&thread=<id>`, `/mail?mailbox=<id>` | `view=all` Web; mailbox Expo (A-M5, A-M2) | MAIL | gap for `view=all` |
| D-5 | Workspace search (`sources.ts:121`, `:131`, `:37`, `:86`) | `/finances/transactions?transactionId=<id>`, `/finances/accounts`, `/settings?section=calendar`, `/settings?section=mail&reviewRule=<id>` | Transaction link Expo (A-F8); accounts Expo; settings Expo after canonicalization (NOH-158) | FIN | `navigation/dispatch.test.ts` (transaction link, settings links) |
| D-6 | Apple association file (`apps/web/public/.well-known/apple-app-site-association`) | `/tasks?task=`, `/reminders?reminder=`, `/finances/transactions?transactionId=`, `/calendar?event=`, `/mail?thread=`, `/plaid/return` | Browser keeps the web URL; iPhone maps through `apps/mobile/src/features/links/parse.ts:22-50` | IOS | `features/links/parse.test.ts`; `deploy/mac-mini/public-nginx.test.mjs` (serves the file as JSON) |
| D-7 | Native link intent (`apps/mobile/src/app/+native-intent.ts:5`, `features/links/intent.ts:10-16`) | Any https URL on the app origin; queued in `pending.ts` and opened by `opener.tsx:19-32` after sign-in; custom-scheme paths keep router handling | n/a on web | IOS | `features/links/opener.test.tsx` |
| D-8 | Push (`apps/api/src/native-push-service.ts:209`, `:233`, `:253`, `:275`) | `/finances/review?contextualQuestion=<id>`, `?case=<id>`, `?approval=<id>`, `/finances/review`, `/finances/activity` | Expo through the aliases in I-2 (NOH-163); the Vite release still uses W-12 and W-13 | IOS | `navigation/dispatch.test.ts`; `finances/web-route.test.ts` |
| D-9 | Review projections (`apps/api/src/mail-review-projection.ts:87`, `:116`, `:140`; `calendar-review-projection.ts:6`; `task-review-projection.ts:6`) | `/mail/review`, `/mail/review?question=<id>`, `/settings?section=mail&reviewRule=<id>`, `/calendar`, `/tasks` | Web redirect then page; on the Expo host the mail rule link opens Expo's rule screen (NOH-158) | TODAY | `app.test.tsx` redirect cases; gap for `?question=` |
| D-10 | Finance work (`apps/api/src/finance/work-resolver.ts:59`, `:366`; `finance-sms-acknowledgement.ts:162`; `finance-status-service.ts:1069-1080`; `finance-period-review-service.ts:298`) | `/finances/review?contextualQuestion=<id>`, `/finances?review=open`, `/finances/accounts`, `/finances`, `/finances/reviews` | Review links and `/finances/reviews`: alias (I-2); `/finances/accounts` and `/finances`: Expo | FIN | `app.test.tsx:5762`; `navigation/dispatch.test.ts` |
| D-11 | Assistant and notices (`apps/api/src/assistant-service.ts:340-343`; `mail-managed-notices.ts:160`; `today-dashboard-notices.ts`) | `/settings?section=workspace-access`, `/reviews`, `/settings?section=connections`, `/today`, `/mail/decisions` | Vite: web redirects. Expo host: all Expo, Settings links after canonicalization (NOH-158) | TODAY | `apps/api/src/mail-managed-notices.ts` tests; gap for the redirect chain |
| D-12 | Connector callbacks (`apps/api/src/app.ts:452`, `:485`, `:1089`, `:1188`; `connector-service.ts:3669-3672`; `x-bookmarks-service.ts:233`) | Return to `/setup` or `/settings?section=connections` | `/setup`: the Expo shell's setup screen confirms `connection_attempt` or `connection_result=restart_required` in one Sonner toast and drops the parameters (flag on); web otherwise (W-6). `/settings?section=connections`: a return carrying `connection_result` is unmodeled, so the web page keeps it and shows the connection outcome; a bare `/settings?section=connections` is Expo after canonicalization (NOH-158) | SHELL | `app.test.tsx` connector flows; `features/shell/account-setup.test.tsx`, `setup-steps.test.ts` (Expo `/setup` return); `navigation/dispatch.test.ts` (both Settings returns) |
| D-13 | Email links (`apps/api/src/app.ts:1823`, `:1833`) | `/?verifyEmail=<t>`, `/?resetPassword=<t>` | Web (W-3) | SHELL | `e2e/account-recovery.spec.ts` |
| D-14 | Notification providers (`apps/mobile/src/features/notifications/provider.ios.tsx:177`) | `/task-editor?<target>` inside the app | iPhone only | IOS | gap: no simulator test |
| D-15 | Today and list openers (`briefing/today.tsx:178-184`, `tasks/task-list.tsx:293-303`, `briefing/weekly-check-in.tsx:37`, `search/destinations.ts:59-61`) | `/task-editor?id=<id>&kind=task|reminder[&readOnly=0|1][&deleted=0|1]` | Expo (B-5) | TASKS | `e2e/expo-workstation.spec.ts:79-82` |

## E. Desktop (Tauri and macOS) entries

| ID | Entry (file:line) | Shape | Behavior | Owner | Verification |
| --- | --- | --- | --- | --- | --- |
| E-1 | `nohmi://open?path=<route>` (`apps/desktop/src-tauri/src/lifecycle.rs:74-83`) | Route must pass `safe_route`: starts with `/today`, `/tasks`, `/reminders`, `/calendar`, `/settings`, `/finances`, `/mail`, `/goals`, `/motives`; rejects `\`, `#`, line breaks, `..` (`lifecycle.rs:51-72`) | Web handler calls `navigate(path)` (`apps/web/src/features/desktop/events.ts:31`). `/messages`, `/reviews`, `/setup`, `/downloads` and native-style paths cannot be opened this way | MAC | Rust tests `lifecycle.rs:393-394` |
| E-2 | `nohmi://join?url=&serverUrl=&accountId=` | Non-route action | Deferred until an account exists (`lifecycle.rs:97-107`) | MAC | gap: no migration-specific check |
| E-3 | Tray and menu (`lifecycle.rs` `DESKTOP_SETTINGS_ROUTE`, `RITUAL_SETTINGS_ROUTE`) | `/settings?page=desktop`, `/settings?page=rituals` | Canonical (NOH-158) | MAC | `lifecycle.rs` `tray_settings_routes_are_canonical_and_safe` |
| E-4 | Pet (`apps/desktop/macos/Sources/PersonalOsNative/PetScene.swift`) | `/settings?page=pet`, `/today` | Canonical (NOH-158); browser-only redirect rules do not apply inside Tauri (W-23). The pet page stays on the web host; Expo's browser Settings list links it in the Mac app | MAC | gap: no Swift test for the pet menu path |
| E-5 | Notifications (`Notifications.swift:549`, `:655`, `:691`; `Models.swift:289`, `:299`, `:317`; `coordinator.rs:500`, `:508`) | `/mail?thread=<id>`, `/mail`, `/tasks`, `/reminders`, `/calendar`, `/today`; `Bridge.swift:323` requires the `/mail` prefix | Expo for `/mail?thread` (A-M2) | MAC | `apps/desktop/macos/Tests/PersonalOsNativeTests/NativeTests.swift` |
| E-6 | Widgets (`apps/desktop/macos/Widgets/PersonalOsWidgets.swift:56-61`, `:193`, `:241-323`) | `nohmi://open?path=` with `/today`, `/tasks`, `/reminders`, `/calendar`, `/finances`, `/mail` | Same as E-1 | MAC | `pnpm test:native` (Swift); gap for a candidate Expo build |
| E-7 | Tauri build config (`apps/desktop/src-tauri/tauri.conf.json`) | `beforeBuildCommand` runs `scripts/expo-renderer.mjs build` (the Expo desktop export, shell on); `frontendDist` is `apps/mobile/dist-desktop`; `devUrl` is Expo's server on 5173 (NOH-300). `tauri.vite.conf.json` restores Vite | Local and CI builds are Expo; signed macOS releases and Windows pass the Vite overlay until the cutover | MAC | `apps/desktop/scripts/expo-renderer.test.mjs`; CI desktop job runs `expo-renderer.mjs check` |
| E-8 | Expo desktop demo (`apps/desktop/src-tauri/tauri.expo-demo.conf.json`; `apps/desktop/scripts/build-expo-demo.mjs`) | Separate identifier and scheme `personal-os-demo`; the release renderer build with the worktree's local API | Local-only build | MAC | gap: no automated launch check |
| E-9 | Desktop overlays and web-root (`apps/web/src/web-root.tsx`; `features/desktop/*`) | Rendered inside both hosts; `__TAURI_INTERNALS__` suppresses worker registration | Both hosts | MAC | `apps/web/src/web-root.test.tsx`; `apps/web/src/expo-host.test.tsx` |

## F. Service workers and public outputs

| ID | Artifact (source) | Produced by | In Expo export | Owner | Verification |
| --- | --- | --- | --- | --- | --- |
| F-1 | Vite `/sw.js` and `workbox-*.js` precache the shell. The fallback excludes `/previews/` and public documents. API requests use the network. The application registers the Vite `autoUpdate` client in `apps/web/src/main.tsx`. | Vite | The export supplies its own retiring `/sw.js` at the same URL. | PWA | `e2e/check-landing-pwa.mjs` covers landing versus app registration. `e2e/check-pwa-upgrade.mjs` exercises the installed registration client on a fixture shell. |
| F-2 | `expo-sw.js` (`apps/mobile/web-host/expo-service-worker.js`): shell allowlist precache, network-first navigation with `offline.html`, excludes `/v1`, `/mcp`, `/health`, `/.well-known`, and the public document roots, and OAuth/token queries (lines 33-39). Does not exclude `/previews/` | `export-app.mjs` `addExportPwa` | Yes; generated per export | PWA | `pnpm test:expo-pwa` (`e2e/check-expo-pwa.mjs`) |
| F-3 | Vite → Expo handoff and reverse rollback | `apps/mobile/web-host/retire-vite-worker.js` waits for all controlled windows to close before clearing Workbox caches and unregistering. `register-pwa.js` defers Expo registration until a later load. | Yes | PWA | [Upgrade rehearsal](expo-web-migration.md#vite-worker-handoff-and-critical-precache-noh-160) covers interrupted updates and a held save across two tabs. Real candidate upgrade and rollback remain open. |
| F-4 | `manifest.webmanifest` / `apps/web/pwa-manifest.json`: `start_url: /today` | Vite PWA; Expo copies the same file (`export-app.mjs:15`) | Yes | PWA | `e2e/check-expo-pwa.mjs` |
| F-5 | `offline.html`, `register-pwa.js` | Expo export only | Yes | PWA | `e2e/check-expo-pwa.mjs` |
| F-6 | Public documents: `/about`, `/docs` (hub), `/docs/guide`, `/docs/research/<essay>` (from `docs/design/research` via `content/public/research.json`), `/docs/{today,mail,tasks,calendar,finances,agents}`, `/privacy`, `/terms`, `/data-use`, `/sms`, `/support` (HTML in `apps/web/content/public`; rendered by `apps/web/scripts/generate-public-documents.tsx` into gitignored `apps/web/public/<slug>/index.html`; stylesheet link rewritten in `vite.config.ts` `generateBundle`) | Vite build plus generator | Yes; `export:web` runs the generator with `--export`, linking the export's own stylesheets (NOH-159) | PUB | `e2e/public-documentation.spec.ts:40`, `:83`; `deploy/mac-mini/public-nginx.test.mjs` (directory redirect); `e2e/compare-static-output.ts` with `e2e/fixtures/static-output-responses.json` (NOH-159) |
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
| G-4 | `.github/workflows/ci.yml` desktop and desktop-package jobs | macOS builds and checks the Expo desktop export through `tauri build`; Windows passes `tauri.vite.conf.json` | MAC | Moved in NOH-300 (macOS); Windows deferred |
| G-5 | `.github/workflows/release.yml:82`, `:102-120` | macOS DMG: Vite web build, then Tauri signing and notarization with `PERSONAL_OS_TAURI_CONFIG=src-tauri/tauri.vite.conf.json` | MAC | Disposition: drop the override at the desktop cutover (phase 5) after the hands-on Mac checks |
| G-6 | `.github/workflows/release-windows.yml:24`, `:41` | Windows NSIS installer: Vite web build, `tauri build` with `--config src-tauri/tauri.vite.conf.json` since the default became Expo (NOH-300); `workflow_dispatch` only; deferred platform | REL | See "Windows workflow disposition" below |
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

## I. Route convergence audit (NOH-163)

Package 25. Taken against `dispatch(location)` and `owns(path, search)` in
`apps/mobile/src/navigation/dispatch.ts` on branch `claude/noh-163-route-convergence` (base
`d43147ef`). Where a row's **Local result** in sections A to D differs from this table, this table is
current. Every disposition is a case in `navigation/dispatch.test.ts`, the family guard test, or
`app-tests/web-layout.test.tsx`. Dispatch takes no account input, so signed-out, ordinary and demo
browsers get the same owner and href; signed-out entry goes to `/login?next=` with the dispatched
href, and `navigationReturnTarget` returns that href unchanged for every alias (`dispatch.test.ts`,
"Expo aliases"). Demo content differs only inside the decisions screens (B-4).

Dispositions: **Expo** (a guard or `expoPaths` owns the shape), **alias** (`expoAlias` replaces the
address with an Expo screen, history replace, fragment kept), **web** (the compatibility renderer
keeps it; listed in I-3 with its exit).

### I-1. Inventory rows

| Rows | Disposition | Reason |
| --- | --- | --- |
| A-T1 to A-T6, A-T11 to A-T13 | Expo | Tasks guard accepts every canonical workspace, record, directory and archived-container shape; `/tasks/` and `/reminders/` are stripped first |
| A-T6b, A-T8 to A-T10 | web (A-T8 invalid ids recover to `/tasks` in Expo) | Archive links with extra keys, unknown views and invalid directory values have no Expo reading; recovery is handled by the shared contract |
| A-T7 `?review=open`, alone or beside other keys | alias → `/tasks/decisions` | The web host already treats `/tasks/decisions` and `/tasks?review=open` as one page (B-4, W-14); the iPhone decision stack wins. The decision stack is a page, not an overlay, so other keys are dropped |
| A-T7 `?review=<item>`, alone or beside other keys | alias → `/tasks/decisions?review=<item>[&return=<encoded /tasks?<other keys>>]` (`return` only when other keys were written) | Package 19: `ItemReview` (`features/decisions/item-review.tsx`) focuses the item above the decisions; it closes to `return` (same workspace only, through dispatch), else to the decisions. A gone item closes with one Sonner notice. Item kinds: below |
| A-C1, A-C2, A-C7 | Expo | Day, agenda and linked-event shapes (NOH-149, NOH-150) |
| A-C3, A-C4 | Expo | Week and month grids and the preference-driven default layout (I-4) |
| A-C5 `review=open` (also `/calendar/review`) | alias → `/calendar/decisions` | Same equivalence as A-T7 |
| A-C5 `review=<item>` | alias → `/calendar/decisions?review=<item>[&return=…]` | Same as A-T7 items (package 19) |
| A-C5 unmodeled keys without `review` | web | No Expo reading |
| A-C6 | Expo after recovery to `/calendar` with a notice | Recovery lands on the bare layout (A-C3) |
| A-M1, A-M2, A-M4 drafts | Expo | Mail guard; draft conversations moved in NOH-163 |
| A-M3 | Expo except `compose=reply` with no `thread` (web) | `layout=desktop`, legacy spellings and repeated `account` are read by the shared Mail destination (NOH-151) |
| A-M4 long search | web | The Mail API rejects searches over 200 characters |
| A-M5 `view=all&thread` | Expo after canonicalization | Shared contract drops `view=all` |
| A-M5 `?review=open` (also bare `/mail/review`) | alias → `/mail/decisions` | Same equivalence as A-T7 |
| A-M5 `?review=<item>` (also `/mail/review?question=<id>`) | alias → `/mail/decisions?review=<item>[&return=…]` | Same as A-T7 items (package 19). A focused review or the questions open without an active Mail agent; the bare decision deck still returns to `/mail` without one |
| A-M5 `view=lists` or `managed=lists`; `managed=lists&list=<id>` | alias → `/mail/managed`; `/mail/managed?list=<id>` | Expo's managed lists screen (package 19) |
| A-M5 `view=setup` or `managed=setup` | alias → `/mail/managed?view=setup` | The same screen opens its Mail agent settings |
| A-M5 `view=decisions` or `managed=decisions` | alias → `/mail/decisions` | The managed decision deck |
| A-M5 `view=questions` | alias → `/mail/decisions?view=questions` | `MailQuestionsReview` answers every open Mail question in place; with none it says so once and leaves for the decisions |
| A-M5 a managed page beside any other key (for example `account`, `unread=1`, `managed=decisions&decision=<id>`), and `managed=questions` | web | No Expo reading; the web reader shows these as the inbox or its managed page. Only `view=questions` is aliased |
| A-M5 a repeated `view` or `review` | Expo recovery to `/mail` with a notice | The shared Mail destination calls it ambiguous before any alias |
| A-M6, B-1 to B-7 | Expo | `expoPaths` |
| A-F1 to A-F5, A-F6 `?message=<id>` | Expo | Finance guard |
| A-F6 `?review=open` (also bare `/finances/review`) | alias → `/finances/assistant?view=For+you` | The Assistant's "For you" page is the iPhone review hub: transaction reviews, approvals, review backlog and checks |
| A-F6 `financeTask`, `period=year`, `layout=expanded`, other keys | web | Expanded desktop views and task deep links have no Expo screen |
| A-F7 | Expo recovery to `/finances` with a notice | Repeated keys are ambiguous in the shared contract |
| A-F8 `/finances/transactions?transactionId=<id>` | Expo | Linked transaction, drawn over the ledger it names; **Back to transactions** returns to that ledger |
| A-F8 `/finances/transactions` with `search`, `accountId` (repeatable), `accountIds`, `categoryId` (repeatable), `categoryIds`, `uncategorized`, `flow`, `minAmount`, `maxAmount`, `hasNotes`, `from`, `to`, `pending=pending\|posted`, `reviewState` or `review` (`all\|needs_review\|resolved`), `sortBy`, `sortDirection`, `view=table`, `transactionId` | Expo (NOH-155) | `readLedger` in `features/finances/ledger-url.ts` checks each value against the API's `financeTransactionQuerySchema`; the browser ledger draws columns at 768 px and wider and the iPhone rows below. Changes write the canonical address (`ledgerHref`: comma lists, fixed order, defaults omitted); the address is kept as written until something changes. The shell's `#finance-add-transaction` opens the Expo transaction editor once |
| A-F8 `/finances/activity` | alias → `/finances/assistant?view=Activity` | iPhone activity list with evidence |
| A-F8 `/finances/reviews/<id>`, `/finances/reviews` | alias → `/finance-reviews?view=period&id=<id>`, `/finances` | iPhone period review; the web list path already redirects to `/finances` |
| A-F8 `/finances/review?contextualQuestion\|case\|item=<id>` | alias → `/finance-chat-reference?id=<id>&kind=contextual_question\|review_case` | The iPhone reference screens answer the question or open the case's transaction |
| A-F8 `/finances/review?approval\|question=<id>` | alias → `/finances/assistant?view=For+you` | Approvals are decided from the "For you" list; there is no single-approval screen, so the id is not kept |
| A-F8 `/finances/transactions` with `import`, `checks`, `financeTask`, `layout=expanded`, `spending`, `merchantIds`, `item`, `view=cards`, `group`, a repeated single-valued key, or a value the API would refuse; `/cashflow`, `/subscriptions`, `/wealth`, `/automations`, `/setup`, `/imports`, `/health`, `/profile`, `/review/legacy` | web | Ledger tools, card presentation, exact spending evidence and setup sections are web-only (I-3) |
| B-8 | n/a | Navigation owner metadata, not a route |
| B-9 | Expo (Settings, NOH-158), iPhone-only screens stay native | Canonical Settings pages, their screen-address aliases and the Expo Settings screen addresses; see I-3 for the pages that stay web |
| W-1 to W-8 | web | Shell, auth, setup, downloads and dev pages (packages 18, 21) |
| W-9, W-14 to W-17 | Expo | `/today`, decisions, `/messages`, `/reviews` |
| W-10, W-11 | Expo for the shapes above, else web | Per family rows |
| W-12, W-13 | Expo, alias or web per the A-F rows | Per-shape, above |
| W-18 to W-23 | Expo after canonicalization (NOH-158), except the I-3 Settings fallbacks | Expo renders every page and subpage it has a screen for; setup, the desktop pages, unmodeled keys and non-rule review tokens stay web |
| W-24 | web wildcard | Every path no guard, alias or `expoPaths` entry claims |
| W-25 | alias for `review=open` and, on Calendar, Mail and Tasks, item tokens; Finance item tokens per A-F6 | See A-T7, A-C5, A-M5, A-F6 |
| D-1, D-2 | Expo | Task, reminder, list and project links (Tasks guard) |
| D-3 | Expo after reordering | Calendar search link (Calendar guard) |
| D-4 | Expo: `view=all&thread` after canonicalization, `mailbox` as written | Mail guard |
| D-5 | Expo: `/finances/transactions?transactionId=<id>`, `/finances/accounts`, and after canonicalization `/settings?section=calendar` and `/settings?section=mail&reviewRule=<id>` | Finance guard; Settings guard (NOH-158) |
| D-8 | alias for every shape | Finance push links (I-2) |
| D-10 | alias: `/finances/review?contextualQuestion=<id>`, `/finances?review=open`, `/finances/reviews`; Expo: `/finances/accounts`, `/finances` | Finance work, SMS and status links; the last two are owned by the Finance guard as written |
| D-15 | Expo | `/task-editor` (`expoPaths`) |
| D-9 | alias for bare `/mail/review` and `/mail/review?question=<id>`; `/calendar` and `/tasks` follow their family rows | Question review cards answer in `ItemReview` (package 19) |
| D-11 | Expo for `/reviews`, `/today`, `/mail/decisions` and the Settings links after canonicalization | Settings guard (NOH-158) |
| D-6, D-7, D-12 to D-14 | n/a or web | iPhone link handling, connector returns and email tokens are outside browser dispatch |

### I-2. Paths and queries Expo now owns (NOH-163)

| Written location | Expo location |
| --- | --- |
| `/tasks?review=open` | `/tasks/decisions` |
| `/calendar?review=open`, `/calendar/review` | `/calendar/decisions` |
| `/mail?review=open`, `/mail/review` | `/mail/decisions` |
| `/finances?review=open`, `/finances/review` | `/finances/assistant?view=For+you` |
| `/finances?review=finance-contextual:<id>`, `/finances/review?contextualQuestion=<id>` | `/finance-chat-reference?id=<id>&kind=contextual_question` |
| `/finances?review=finance-review:<id>`, `/finances/review?case=<id>` or `?item=<id>` | `/finance-chat-reference?id=<id>&kind=review_case` |
| `/finances?review=finance-action:<id>`, `/finances/review?approval=<id>` or `?question=<id>` | `/finances/assistant?view=For+you` |
| `/finances/activity` (no query) | `/finances/assistant?view=Activity` |
| `/finances/reviews/<id>` (no query) | `/finance-reviews?view=period&id=<id>` |
| `/finances/reviews` (no query) | `/finances` |
| `/mail?[account=…&]thread=<id>&view=drafts[&compose=reply][&layout=desktop]` | Same address: drafts list with the conversation open beside it |
| `/mail?mailbox=<id>&view=drafts` | Same address: drafts for the selected accounts, mailbox ignored |

Package 19 (workspace item reviews and managed Mail pages):

| Written location | Expo location |
| --- | --- |
| `/{calendar,mail,tasks}?review=open` beside other keys | `/{workspace}/decisions` |
| `/{calendar,mail,tasks}?review=<item>` | `/{workspace}/decisions?review=<item>` |
| `/{calendar,mail,tasks}?<other keys>&review=<item>` | `/{workspace}/decisions?review=<item>&return=<encoded>`, where `<encoded>` is `/{workspace}?<other keys>` percent-encoded as one value, for example `/tasks?view=today&review=attention:<id>` → `/tasks/decisions?review=attention%3A<id>&return=%2Ftasks%3Fview%3Dtoday` |
| `/mail/review?question=<id>` | `/mail/decisions?review=mail-question:<id>` |
| `/mail?view=lists`, `/mail?managed=lists` | `/mail/managed` |
| `/mail?managed=lists&list=<id>` | `/mail/managed?list=<id>` |
| `/mail?view=setup`, `/mail?managed=setup` | `/mail/managed?view=setup` |
| `/mail?view=decisions`, `/mail?managed=decisions` | `/mail/decisions` |
| `/mail?view=questions` | `/mail/decisions?view=questions` |

`review` must be one opaque token (`isToken`). On Calendar and Mail the shared destination reads `review` first, so a repeated or malformed one recovers to `/calendar` or `/mail` with a notice; on Tasks, which does not model `review`, it stays on the web. A `return` is created only when the link carried other query keys; otherwise the review closes to the decisions. The
focused item, by its projection prefix: `attention:<id>` (Calendar, Mail, Tasks) shows its title,
summary and preview with **Mark resolved** and **Dismiss** against its loaded version, each one
Sonner toast with a ten-second Undo that reopens it; `mail-question:<id>` shows the question's
reason with its choices or a typed answer and **Open conversation**; `mail-rule:<id>` is the rule
card the Mail deck focuses first; `mail-run:<id>` shows the turn with every open Mail question;
`reconnect:<workspace>:<account>` and any other item offer the owner's action through dispatch
(Settings stays web, package 20). The work items are read afresh when the
review opens; only a successful read made on that screen can close it as gone, with one Sonner
notice (when a source could not be read it says so instead), and a failed read keeps it open with a
Sonner Retry, as do failed reads of an item's own details. An attention item whose own read finds it no
longer open closes the same way; a Mail turn whose last question was answered on that screen closes
without the notice. A review navigates at most once, and never after its screen is gone. When the
Mail source cannot be read, the questions view says so with Retry. A requested Mail rule shows even after
"Remind me tomorrow". On iPhone, **Open conversation** goes through the link opener. A repeated or
empty `review`, `return` or `view` route parameter reads as absent. **Later** closes without
answering.

Aliases accept only the keys shown; anything extra stays with the family's normal rule. A
conversation whose last message was removed (404, 403 or 410 on reread) now asks an open reply's
composer guard (NOH-153) before returning to the list; while the person keeps the reply, the
reader stays with the notice and **Return to mailbox**.

### I-3. Remaining web fallbacks

| Family | Fallback shapes | Disposition and exit |
| --- | --- | --- |
| Tasks | `archive` with extra or unknown keys; unknown `view`, `sort`, `containerStatus`, `containerSort`, `details`; directory paths with a query; a repeated or malformed `review` (web: the Tasks destination does not model `review`) | The invalid-value shapes have no Expo reading and retire with the Vite host (package 32). Review links moved with package 19 (I-2) |
| Calendar | Unmodeled keys (for example `layout`) without `review` | Retire with the Vite host (package 32). Item reviews moved with package 19 (I-2); a repeated or malformed `review` is not a fallback: it recovers to `/calendar` with a notice. The grids and default layout moved in I-4 |
| Mail | A managed page beside other keys (`view=lists&account=<id>`, `managed=decisions&decision=<id>`) and `managed=questions` (a repeated `view` or `review` recovers to `/mail` with a notice instead); `compose=reply` without `thread`; `q` over 200 characters | Managed pages alone and every review link moved with package 19 (I-2). `managed=decisions&decision=<id>` names a managed decision the Expo deck cannot focus by id yet (it focuses by thread); the other combinations have no defined reading (retire with package 32); reply without a conversation has no defined target (keep, recover in package 32); long search is an API limit (keep) |
| Finance | Ledger shapes `readLedger` refuses: `import=1` and `/finances/imports` (CSV import dialog over the ledger), `checks=1`, `financeTask=*` and `/finances/health` (ledger checks and setup tasks), `spending=<json>` (exact Spending evidence with its contribution header and recovery link), `merchantIds` (no merchant names or picker in Expo), `view=cards` and `group` (card presentation and grouping), `item` (review item), repeated single-valued keys and values the API would refuse; `layout=expanded` on overview, accounts, spending, plan and transactions; `period=year`; `/cashflow`, `/subscriptions`, `/wealth`, `/automations`, `/setup`, `/profile`, `/review/legacy`; `?review=` tokens other than the four above | The ledger's tools and card view stay with the web ledger, reached by **Detailed view** (`layout=expanded`), until they move in package 17 follow-ups or retire with the Vite host (package 32); CSV export in the browser (Expo's export shares only on iPhone) and bulk categorization stay on the web ledger too; setup and profile move with package 20 |
| Settings | `?page=profile&subpage=setup` (setup checklist); `?page=desktop`, `pet`, `wallpaper`, `notifications` (desktop pages and their browser redirects, W-23); `review` tokens other than `mail-rule:<id>` (web review overlay); unmodeled keys beside `page`; `/settings/notifications/*` and `/settings/widgets` (iPhone push policy and Widgets & Siri, no browser screen); `/profile`, `/monitoring` | Setup has no Expo screen yet (package 18 setup work); desktop pages belong to the Mac app (package 23) and the downloads page; item review cards move with package 19; the rest retire with the Vite host (package 32). Expo's browser Settings list links the desktop pages for the host (Desktop App in a browser; Desktop App, Notifications, Pet and Wallpaper in the Mac app) |
| Shell and public | `/`, `/downloads`, `/dev/errors`, the W-24 wildcard. With the Expo shell flag on, the shell itself draws `/login`, `/forgot-password`, `/signup`, token links and `/setup` (package 18); with it off they stay in the web host | `/`, `/downloads` and `/dev/errors` with package 21; the wildcard retires with the Vite host; the package 18 screens leave the web host when the flag becomes the default (see `expo-web-migration.md`, "Expo-native browser shell") |

### I-4. Calendar week and month grid

The web grid is about 1,500 lines inside `apps/web/src/app.tsx` (`DayCalendarView`,
`WeekCalendarView`, `TimeAxis`, `TimelineNow`, `CalendarDropPreview`, `CalendarCreateSelection`,
`TimelineEvent*`, both context menus, `CalendarAllDayEvents`, `MonthCalendarView`). Expo now owns
every Calendar view in the browser; the Vite release keeps shipping the web grid until package 32.

Done (NOH-149 grid follow-up):

- Step 2: `@personal-os/client-features/calendar` `grid.ts` holds the period math
  (`calendarGridDays`, `calendarGridStep`), the default layout (`calendarDefaultView`,
  `compactCalendarWidth`), drop snapping (`calendarDropMinute`) and `calendarMovedTimes`. The web
  `calendarPeriodDays` delegates to it.
- Step 3: `apps/mobile/src/features/calendar/grid.web.tsx` (toolbar, page keys, data, moves),
  `week-grid.web.tsx` and `month-grid.web.tsx`, DOM-rendered on the mobile data hooks. A writable,
  non-repeating timed event moves by drag (15-minute snap, any shown day) or Alt+arrow keys
  (15 minutes, one day) through `useEventWrites().move`: conditioned on the dragged revision, one
  Sonner toast, ten-second Undo that moves it back on the new revision. An empty hour slot opens
  `/calendar-event-edit?day&time`. Page keys: Left/Right page, `t` today, `d`/`a`/`w`/`m` views.
- Steps 4 to 6: `calendar.web.tsx` resolves the layout (written `view`, else the account
  preference, else viewport) without rewriting the address; the guard accepts every valid
  destination except `review`. Tests: guard and `dispatch.test.ts` positives,
  `browser-route-screen.test.tsx`, `grid.web.test.tsx`, `grid-move.test.tsx`.

Remaining:

1. Step 1, moving the web grid out of `app.tsx` into `apps/web/src/features/calendar/grid/`, is
   not needed for Expo and can wait for package 32, which deletes it with the Vite host.
2. Parity gaps in the Expo grid: range selection to create (a click opens a one-hour slot),
   resizing an event's end, dragging all-day events and month-cell moves, the web context menus,
   follow-scroll snapping (`snapToFollow`, `followSnapSensitivity`) and the reconnect-account
   toast. A repeating event is moved only from its editor.
3. Browser acceptance: `e2e/expo-workstation.spec.ts` ("Expo Calendar week grid …") covers page
   keys, opening and closing an event, and an Alt+ArrowDown move with one toast and Undo on the
   export host. `e2e/product.spec.ts` finds timeline events by `data-testid="calendar-timeline-event"`
   on both renderers; the rest of that spec (Today's "up next" login wait and the desktop shell
   geometry test's web view picker and grid classes) is still Vite-only.
4. Step 7: delete `CalendarPage`'s grid at package 32.

### I-5. React Router imports and web-host bridge callers

`apps/web` has 97 non-test modules importing `react-router-dom` after this change. None of the route
modules can be deleted while the Vite artifact ships (G-1 to G-6): it serves every family through
the same tree. Dispositions: **delete-now** (dead), **delete-after X** (the retirement that frees
it), **keep** (with reason).

| Module (under `apps/web/src`) | Disposition |
| --- | --- |
| `features/reviews/entry.tsx` | Deleted in NOH-163: no importer, no test |
| `features/mail/thread-stewardship.tsx`, `features/finances/profile-editor.tsx` | Deleted in NOH-233 with their tests, design-library story and catalog links |
| `web-root.tsx` (`BrowserRouter`), `expo-host.tsx` (bridge re-exports `Link`, `useLocation`, `useNavigate`), `components/expo-workspace.tsx` | Keep: the compatibility host and the Expo bridge. Delete after package 32 |
| `navigation/destinations.ts` | Keep: React Router adapter of the shared contract. Delete after package 32 |
| `app.tsx` | Delete after package 32; its route tree is the fallback list in I-3, and its Calendar grid follows I-4 |
| `components/app-recovery.tsx`, `components/error-page-preview.tsx`, `features/public-site/login-destination.tsx`, `features/setup/page.tsx` | Delete after package 18 (NOH-156) moves sign-in, setup and recovery. Prerequisite: remove `app.tsx`'s static imports of `LoginDestination` and `AppRecovery` and its lazy loads of `error-page-preview` and `features/setup/page`; until then these modules are live |
| `components/key-metrics.tsx`, `components/mobile-workspace-dock.tsx`, `components/workspace-breadcrumbs.tsx`, `components/workspace-search.tsx`, `features/workspace-search/search.tsx` | Delete after package 32: the compatibility shell chrome still wraps Expo bodies |
| `features/activity/page.tsx`, `features/settings/{agent-access,profile-rows,settings-field-focus,settings-layout,settings-search}.tsx`, `features/settings/dev/data-state-preview.tsx` | Delete after package 20 (NOH-158) |
| `features/connections/authorization-outcome.tsx` | Delete after package 20 moves `/settings?section=connections` and the Expo shell becomes the default: the `/setup` return already lands in the Expo shell when its flag is on (D-12, package 18) |
| `features/desktop/downloads.tsx` | Delete after package 21 (NOH-159) |
| `features/desktop/events.ts` | Delete after package 23 (NOH-161): `nohmi://open` navigates the compatibility router |
| `features/calendar/stewardship-page.tsx`, `features/calendar/workspace-header.tsx` | Delete after package 32 (I-4 is done for the Expo host) |
| `features/mail/{floating-compose,mail,managed-deck,managed-lists,managed-page,stewardship-page,workspace-header}.tsx` | Delete after the Mail managed pages and question review move (packages 14 and 19), then package 32 |
| `features/finances/workspace-access.tsx` | Keep: exported to Expo (`FinanceWorkspaceAccess`) through the bridge; delete after the Finance access gate is ported (package 17) |
| The other 40 `features/finances/*` modules (`accounts-page`, `accounts-view`, `activity-entry`, `automation-verification`, `automations-page`, `budget-approval`, `budget-pace-graph`, `cashflow-page`, `cashflow-planning-views`, `cashflow-planning`, `cashflow-timeline`, `contextual-question`, `conversation-host-summary`, `conversation-page`, `conversation-review-batch`, `conversation-thread`, `finance-recovery-return`, `host-settings`, `navigation`, `overview-page`, `overview-settings`, `page`, `period-review-page`, `plan-page`, `position-material`, `prerequisite-screen`, `presentation-preferences`, `recurring-cost-ladder`, `reimbursement-journey`, `review-backlog`, `review-page`, `setup-maintenance`, `setup-page`, `spending-detail`, `spending-page`, `spending-transactions-link`, `transaction-checks`, `transaction-controls`, `workspace-header`, `workspace-page`) | Delete after package 17 (ledger, expanded views, setup sections) and package 32 |
| `features/reminders/page.tsx`, `features/tasks/{container-pins,containers-page,create-flow,page,presentation-preferences,task-dialog,task-navigation,workspace-controls,workspace-header,workspace-page}.tsx` | Delete after package 32: Expo owns every Tasks shape it reads, and the rest are I-3 fallbacks |
| `features/reviews/{demo-decisions,flow,navigation,page,review-actions}.tsx` | Delete after item review cards move (package 19); the overlay serves every `?review=<item>` fallback |
| `features/texting/{agent-settings,conversation-setup,conversation-view,conversation,page}.tsx` | Delete after package 32: `/messages` is Expo on the Expo host, but the Vite release still serves it |

Web-host bridge callers in `apps/mobile` (imports from `@personal-os/web/*`):

| Caller | Imports | Disposition |
| --- | --- | --- |
| `app/_layout.web.tsx` | `ExpoWebHost`, `expoRendererTransport`, `useRendererLocation` | Keep until package 32: the compatibility shell owns history, auth gates and chrome |
| `features/tasks/browser-workspace.web.tsx`, `features/mail/browser-workspace.web.tsx`, `app/(workspaces)/calendar.web.tsx` | `useRendererLocation`, `useRendererNavigate`, `RendererLink` (Mail) | Keep until package 32: these screens read and write the address the compatibility router holds; switch to Expo Router params when the shell leaves |
| `app/(workspaces)/finances/_layout.web.tsx` | `FinanceWorkspaceAccess`, `RendererLink`, `useRendererLocation` | Delete after package 17 moves the expanded Finance views |
| `components/dashboard-ui.web.tsx`, `features/manager/message-body.web.tsx` | `@personal-os/web/dashboard-ui`, `@personal-os/web/message-markdown` | Keep: shared UI, not routing; move into a package before package 32 |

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
4. **Server-emitted links (resolved on the Expo host).** At the original snapshot, `calendar?follow=0&…` (D-3), `mail?view=all&thread=…` (D-4) and `finances/transactions?transactionId=…` (D-5) rendered the web UI. On the Expo host they are now Expo-owned (NOH-149, NOH-151, NOH-154), as are Tasks archive links (D-2, NOH-148), and the Finance push links (D-8) are aliased (NOH-163, section I). D-5's Settings links are Expo after canonicalization (NOH-158). The Vite release still renders all of them with the web UI until package 26. Owners: CAL, MAIL, FIN.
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
