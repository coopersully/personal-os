# Expo web migration

nohmi's web UI and its iPhone app are moving into one Expo project (`apps/mobile`), so both
platforms build from one routing tree and one set of shared modules. This document is the plan and
the record of what has landed. Code, tests and the implementation log remain the authority for
what ships; this page does not change any deployment.

Execution tracking uses [COO-281 — Personal workstation](https://linear.app/coopersully/issue/COO-281/personal-workstation).

The approved migration scope covers web/PWA, iPhone and macOS. The Windows build, native Android and dedicated iPad app are deferred. Offline scope covers the shell and retry, existing device queues and online confirmation for consequential writes. The [target architecture and epic plan](../implementation/specs/2026-12-05-target-architecture-and-migration.md) maps that scope to delivery tasks and release gates.

The [route and artifact inventory](expo-route-inventory.md) (NOH-141, taken at `663f3da6`) lists every
path, query and fragment shape with its owning package and verification case. The matrix below
stays the short guide to which screen to edit.

## Today to task detail and sign-in return trace

Recorded for the task destination work (NOH-173) at `663f3da6`. Paths are relative to the repository root.

**Expo web, signed in.**

1. Today opens a row with `router.push({ pathname: "/task-editor", params: { id, kind, readOnly } })` (`apps/mobile/src/features/briefing/today.tsx:178-184`). List rows use the same call with an added `deleted` flag (`apps/mobile/src/features/tasks/task-list.tsx:293-303`); search, weekly check-in and the iPhone notification handler also target it (`features/search/destinations.ts:59-61`, `features/briefing/weekly-check-in.tsx:37`, `features/notifications/provider.ios.tsx:177`).
2. The URL is `/task-editor?id=<id>&kind=task|reminder&readOnly=0|1[&deleted=0|1]`, with no fragment. Expo owns it by exact path (`apps/mobile/src/app/_layout.web.tsx:55`, checked in `owns` at lines 110-111), not by a guard function.
3. The shell adopts the history entry into the Expo navigator without a reload (`apps/web/src/components/expo-workspace.tsx:36-55`, calling `enter` at `_layout.web.tsx:118`). Back returns to Today; `e2e/expo-workstation.spec.ts:79-82` asserts the URL and the return.

**Signed out or expired session on that URL.**

4. The shell gates run before Expo ownership is consulted. `AppContent` redirects any non-auth path to `/login?next=<encodeURIComponent(pathname + search + hash)>` (`apps/web/src/app.tsx:636-642`).
5. The sign-in screen keeps `next` across login, sign-up and recovery (`app.tsx:861-868`) and shows the destination chip (`apps/web/src/features/public-site/login-destination.tsx:14-31`; the label reads "Task Editor").
6. After login the session query resolves and `app.tsx:645-647` navigates to `authenticationDestination(search)`. That function accepts only a same-origin local path, returns `pathname + search + hash`, and falls back to `/today` for `//`, backslashes, control characters, `/` and auth paths (`apps/web/src/features/public-site/auth-navigation.ts:8-27`).
7. The restored `/task-editor?…` repeats hop 2, so Expo opens the same task. No test covers hops 4 to 7 for this path: `app.test.tsx:1975-1985` proves the return only for `/settings?page=security`, and `app-tests/web-layout.test.tsx` never asserts `owns("/task-editor", …)`.

**Legacy aliases of the same destination.**

- `/tasks?task=<id>` and `/reminders?reminder=<id>` are the canonical web record links. The Expo Tasks guard accepts them (`apps/mobile/src/features/tasks/web-route.ts:11-24`), server search emits them (`apps/api/src/workspace-search/sources.ts:51`), and the iPhone association file claims them (`apps/web/public/.well-known/apple-app-site-association`). The iPhone maps them to `/task-editor?id=<id>&kind=…` (`apps/mobile/src/features/links/parse.ts:22-28`, `:74-83`), queues the link (`links/intent.ts:10-16`, `links/pending.ts:14-24`) and opens it after sign-in (`links/opener.tsx:19-32`).
- `readOnly` and `deleted` exist only on `/task-editor`. The iPhone link mapper reads one record parameter and discards the rest (`parse.ts:82`), so no external alias carries them.
- On the Vite release `/task-editor` has no route, so it reaches the workspace wildcard and redirects to `/today` (`apps/web/src/app.tsx:1900`). A sign-in return to this URL therefore loses the task on any Vite-served build. Vite Today opens the task in an in-memory editor with no URL at all (`app.tsx:2847`).

The destination contract must keep `/task-editor?id&kind[&readOnly&deleted]`, `/tasks?task=<id>` and `/reminders?reminder=<id>` round-tripping through sign-in, and must decide what the Vite-served and Expo-served hosts do with each.

## Navigation destinations and dispatch

NOH-145 (package 05) publishes one typed destination per route family in
`@personal-os/client-features/navigation`, built on the Tasks pilot contract
(`packages/client-features/src/tasks/destination.ts`). `parseDestination` returns one of three
results. **Valid** gives a typed destination and its canonical href. **Invalid** gives a defined
recovery (the family root and a Sonner notice). **Unmodeled** means the path or a key is outside
the contract, so the URL stays as written and the compatibility renderer keeps it.
`resolveNavigation` applies the same rules in both router adapters:
[React Router](../../apps/web/src/navigation/destinations.ts) and
[Expo Router](../../apps/mobile/src/navigation/destinations.ts). It rewrites legacy shapes to
canonical form, keeping the fragment. Expo screen addresses such as `/task-editor` stay on the
Expo host. On the Vite host they redirect to the canonical `/tasks?…` path, which fixes the
sign-in return loss in the trace above. A record link that also carries view state, such as
`/tasks?view=today&task=<id>`, is kept as written.

[`apps/mobile/src/navigation/dispatch.ts`](../../apps/mobile/src/navigation/dispatch.ts) is the
single dispatch point. `owns(path, search)` combines the exact-path allowlist with the four
feature guards. `dispatch(location)` first normalizes through the shared contract, then asks
`owns`. To switch a route, edit this module, its inventory row and its parity case together.
`expoAlias(path, search)` (NOH-163) names the Expo screen that replaces a legacy or web-only
address: `/{calendar,mail,tasks}?review=open` opens that workspace's decisions; a review item
(`?review=<item>`, package 19) opens them focused on that item, and when the link carried other
query keys they are kept, encoded as one `return` value, as the page the review closes to (with no
other keys it closes to the decisions); the managed Mail pages open `/mail/managed` or
`/mail/decisions` (`view=lists|setup|decisions|questions`, `managed=lists|setup|decisions`;
`managed=questions` stays on the web); Finance review, activity and push links open their Finance
screens; and an Expo Settings screen address with a canonical form (`/settings/profile`,
`/settings/mail/rule?id=`, `/memory`) becomes `/settings?page=…` (NOH-158). The browser host
applies it at entry
(`dispatch`), on every location it hands Expo (`enter`) and when only the query changes
(`AliasFollower` in `_layout.web.tsx`, which reads the entry and its fragment from one window
snapshot and never replaces an entry newer than the aliased one). The convergence audit and the remaining-fallback list are in
[section I of the route inventory](expo-route-inventory.md#i-route-convergence-audit-noh-163).

Parameter round-trip matrix. Every row is a test in
[`destination.test.ts`](../../packages/client-features/src/navigation/destination.test.ts), and the
dispatch column is a test in [`dispatch.test.ts`](../../apps/mobile/src/navigation/dispatch.test.ts).

| Family | Canonical (parse → serialize is identical) | Legacy → canonical | Invalid → recovery | Server link and Expo dispatch |
| --- | --- | --- | --- | --- |
| Tasks | `/tasks?task\|reminder=<id>` with `from`, `list`, `project` (pilot); `/tasks?list=<id>`; `/tasks?archive=list&list=<id>`; workspace views as written | `/reminders?reminder=` → `/tasks?reminder=`; `?list=<id>&archive=list` → `?archive=list&list=<id>`; `/task-editor` → `/tasks?…` on Vite only | Malformed or ambiguous record, list or project → `/tasks` | `/tasks?list=<id>&archive=list` (D-2): normalized, then **Expo owns** the read-only archived container (NOH-148) |
| Calendar | `/calendar?view&date&event&follow&weekends&review`, in that order | `/calendar/review?question=` → `?review=`; any other key order | Unknown view, impossible date, non-UUID event, `follow`/`weekends` not `0`/`1` → `/calendar` | `/calendar?follow=0&date=&event=` (D-3): reordered, then **Expo owns** it (NOH-149) |
| Mail | `/mail?account*&mailbox&thread&view\|unread&q&compose&layout&review` | `view=all`, `unread=0` and empty `q` dropped; a scope view outranks `unread=1`; `/mail/review?question=` → `?review=mail-question:<id>` | Malformed ids, unknown view, `compose` other than `new`/`reply` → `/mail` | `/mail?view=all&thread=` (D-4): normalized to `/mail?thread=`, which **Expo owns** |
| Finances | `/finances[?review]`, `/chat[?message]`, `/accounts[?accountSearch]`, `/spending[?period&mode]`, `/plan[?view]`, `/assistant[?view]`, `/transactions[?transactionId]` | `/finances/overview` → `/finances`; `/finances/budgets` → `/finances/plan`; `/finances/review[/*]?item\|case\|question\|approval\|contextualQuestion` → `/finances?review=<token>` (push links, D-8) | Malformed ids or unknown period, mode or view → `/finances` | `/finances/transactions?transactionId=` (D-5): **Expo owns** the linked transaction, and the ledger with every filter `readLedger` honors (NOH-155, inventory I-1); push links (D-8) are then aliased to Expo screens (NOH-163, inventory I-2) |
| Today | `/today`, `/messages[?workspace]`, `/reviews`, `/{workspace}/decisions` | `/agent-chat` → `/messages`; `/{workspace}/messages` → `/messages?workspace=<workspace>`; `/settings?section=reviews` → `/reviews` | Unknown `workspace` → `/today` | Expo |
| Settings | `/settings?page[&subpage][&review]` | `?section=`, aliases (`account`, `calendars`, `agents`, `automations`, `motives`, `ritual-data`), `?section=mail&reviewRule=<id>`, `/activity`, `/goals`, `/motives`, `/automations` | Unknown page → `/settings?page=profile` | **Expo owns** every page and subpage with an iPhone screen and `review=mail-rule:<id>` (NOH-158, below); setup, the desktop pages, other review tokens and unmodeled keys stay web, whose host redirects still apply |
| Shell | `/login\|signup\|forgot-password[?next]` (`encodeURIComponent`), `/setup` | An unsafe `next` is dropped; a legacy `next` is canonicalized | — | Web. Verification and reset tokens are never parsed |

Settings in the browser (NOH-158). `features/settings/web-route.ts` is the Settings guard:
`expoSettingsTarget` maps the parsed canonical address to its iPhone screen, `expoSettingsAlias`
replaces an Expo screen address that has a canonical form, and `settingsScreenPaths` lists the
Expo screen addresses without one (Friends, the tour, guidance and record editors). On the web
build `app/settings/index.web.tsx` renders the page beside a searchable Settings list from 768 px
(narrower, the page under a way back to the list), and the `.web.tsx` screen addresses redirect to
their canonical form, so the address bar, reload and back always show `/settings?page=…`. Sessions
open Security (signed-in devices are its first section), Completed outcomes open Goals on the
Completed tab, Appearance opens Profile (the web page has none), and Invitations without
permission open Profile, as on the web page. Setup, the desktop pages (Desktop App, and in the Mac
app Notifications, Pet and Wallpaper), review tokens other than a mail rule and unmodeled keys
such as a connector's `connection_result` stay on the web page; the list links the desktop pages
for the current host. Confirmations in Goals, Rituals and Memory ask with the browser's
`confirm` there (`confirmChoice`), and the browser's ritual device id shares the web host's
`localStorage` key. Full list and exits: [route inventory I-3](expo-route-inventory.md#i-3-remaining-web-fallbacks).

Sign-in return: `navigationReturnTarget` keeps `authenticationDestination`'s safety rules, and
the web adapter test checks they agree. It returns typed destinations in canonical form with
their fragment, invalid ones as their recovery, and unmodeled or view-state forms exactly as
written. `staleDestinationRecovery` sends a 403, 404 or 410 record to the same view without the
record, with a notice.

## Tasks pilot

Today → open task → complete → return (NOH-146) runs on both clients against
`@personal-os/client-features/tasks`. Genuinely shared: the destination parser and return/stale
recovery (`parseTaskDestination`, `taskDestinationReturnHref`, `staleTaskDestinationRecovery`),
the scoped read and completion command with reread reconciliation (`completeTaskCommand`,
`reconcileTaskCompletion`), the cache plan, and the row tokens. Each app still owns a thin
`useTaskCompletion` hook (`apps/mobile/src/features/tasks/task-completion.ts`,
`apps/web/src/features/tasks/task-completion.ts`) that maps the same outcomes to one Sonner toast,
guards against a replaced account and remembers an unknown result so the next attempt rereads
first. The outcome-to-copy mapping is shared too (`taskCompletionNotice`), and the Tasks
workspace on both clients completes one listed task through the same hook with its List or
Project origin (NOH-148); reminders, reopening and multi-select keep the revision-guarded batch.
Platform-specific:
the Expo ten-second Undo and Today query keys, Expo Router's back-or-replace exit
(`editor-return.ts`), the Expo editor's load-failure recovery, keyboard focus return (row refs and
`useFocusEffect` on Expo web; `focus-return.ts` with the dialog's `onCloseAutoFocus` on Vite web),
and the Vite dialog, which edits an in-memory record and therefore meets a deleted task at
completion (`missing`) rather than at load.

## Calendar occurrence edits

NOH-150 moves event edits onto `@personal-os/client-features/calendar`. Genuinely shared: the
occurrence target and its revision (`calendarOccurrenceTarget`, `calendarEventRevision`: the
event's `updatedAt` plus every busy block's), the changed-fields-only update
(`calendarOccurrenceUpdate`), the write classification (`classifyCalendarWriteError`: rejected,
conflict, gone, landed, partial, uncertain), the conflict reread (`updateCalendarOccurrence`), what the
form does with the typed draft (`calendarDraftDisposition`), the notice copy
(`calendarOccurrenceUpdateNotice`) and the return target (`calendarOccurrenceReturn`: the date
the occurrence now starts on, with it selected, keeping view, follow and weekends). A stale save
from a second session is refused with 409; both editors keep the typed draft, stop further saves
and reload the current version only when the person asks (Vite: the toast's **Reload event**;
Expo: the editor's Recovery row). A change every provider effect applied but nohmi has not recorded
(`provider_event_updated` with no pending effects) is reported as waiting for the calendar,
never as saved, and exits to the event's date even without history. A plan that stopped part
way (pending effects remain) is `partial`: no sync finishes it. Only a definitive refusal
leaves the draft sendable; an unconfirmed, partial or conflicting save locks it behind a
reread (Reload, retried until a read succeeds), because the server's provider-effect ledger is
not an idempotency record and a resent draft could repeat the provider write. Edit rejections
mark the fields they name beside the inputs, with the one Sonner toast. Vite drag-to-reschedule carries the same revision. Platform-specific: the Vite dialog's
`useCalendarOccurrenceUpdate` hook and the Expo `useEventWrites` toast machinery, Expo's
back-or-replace exit, and creation, deletion, restore and busy-block writes, which keep their
existing per-app flows. A repeating event is one record on both renderers, so its edit applies to
every occurrence; there is no per-instance exception API, and the Expo browser route no longer
hands a repeating event to the week grid.

## Installed task journey

NOH-147 automates the pilot end to end on an installed iPhone simulator build and in the browser.
Both halves sign in to the disposable e2e API (Docker PostgreSQL with the QA fixtures, see
[QA fixtures](qa-fixtures.md)), open the seeded task **Draft weekly product update** (fixture
record 201, open, revision 1, due today) from Today, complete it, return to Today and then assert
the same final record over HTTP with `assertSingleCompletion` in `e2e/installed-task-journey.ts`:
the same task id, `lifecycle: "completed"`, `completedAt` set, `cancelledAt` and `deletedAt` null,
`revision` exactly one above the revision read before the journey, and exactly one
`task.completed` event for that id in `GET /v1/audit`.

**iPhone (Maestro).** Build once with the API origin baked into the bundle, then run the journey:

```sh
EXPO_NO_DOTENV=1 EXPO_PUBLIC_API_URL=http://127.0.0.1:8827 EXPO_PUBLIC_APP_URL=http://127.0.0.1:8827 \
  PERSONAL_OS_IOS_JOBS=8 pnpm --filter @personal-os/mobile build:simulator
pnpm --filter @personal-os/mobile e2e:installed-task
```

`build:simulator` now pins a UTF-8 locale for `pod install` itself. `PERSONAL_OS_IOS_JOBS`
(default 2) and `PERSONAL_OS_IOS_CONFIGURATION` (`Release` by default, or `Debug` for a Metro-served
build) apply to simulator builds only; archives stay Release with two jobs. The runner
(`e2e/installed-task-journey-ios.ts`) fails closed unless the build's `main.jsbundle` contains the
loopback test origin, so a production-bound build can never run it. It starts `e2e/serve.ts` in
API-only mode (`PERSONAL_OS_E2E_API_ONLY=1`, API port 8827, no web host), creates or reuses a
dedicated simulator named `nohmi QA installed journey`, erases it, installs the build, and runs
`apps/mobile/e2e/maestro/installed-task-journey/sign-in.yaml` (cleared state and Keychain,
permissions denied, tour skipped, `qa-loaded` fixture sign-in, iOS Save Password declined). Before
any mutation it checks that the account gained exactly one session on the test API. It then runs
`complete-task.yaml` (scroll Today to the task row → task details → Record actions → Complete →
`Task completed` toast → back on Today with no open row) and the HTTP assertion. The flows declare
no `env:` defaults because Maestro 2.13 lets a flow's defaults override `-e` values. Requirements:
Docker, Xcode with an iOS simulator runtime and Maestro CLI (`~/.maestro/bin/maestro`, or
`MAESTRO_BIN`). Screenshots, Maestro output and JUnit, `harness.log`, `task-before.json`,
`origin-check.json` and `final-api-record.json` are kept in the
git-ignored `apps/mobile/build/installed-task-journey/<timestamp>/`.

**Browser (Playwright).** `e2e/installed-task-journey.spec.ts` runs on both renderers:

```sh
pnpm exec playwright test e2e/installed-task-journey.spec.ts                                    # Vite
PERSONAL_OS_E2E_RENDERER=expo-export pnpm exec playwright test e2e/installed-task-journey.spec.ts
```

Desktop signs in as `qa-recovery` (its connection-check dialog is snoozed when it appears) and the
mobile project as `qa-loaded`; each completes its own copy of the seeded task, so the two projects
never share a record. `demo-full` is not used because its Today lists that task as **Draft weekly
program update** behind a "Show more" disclosure. On Expo web the task editor has no header
**Record actions** menu, so the spec opens the task from Today, checks the editor, goes back and
completes it with the Today row checkbox; it records this as the `expo-web-editor-gap` annotation.
After the return to Today a second browser context signs in, rereads the same record through
`assertSingleCompletion` and checks that Today has no open row.
The final record is attached to the Playwright report as `final-api-record.json`. When the export
host times out while compiling, prebuild the export with the environment from `e2e/serve.ts` and
pass `PERSONAL_OS_E2E_EXPORT_DIR=apps/mobile/dist`.

**Recorded run (2026-12-05).** A Release simulator build bound to `http://127.0.0.1:8827` (about
80 minutes with eight jobs on the shared host) passed the Maestro journey on an iPhone 18 Pro
simulator (iOS 27.0): sign-in 45 s, completion 17 s, sessions 2 → 3 on the test API, then
`f2000000-0000-4000-8000-0000000000c9` completed at revision 1 → 2 with one `task.completed` event.
Playwright passed both projects on `vite` and on `expo-export`; on `expo-export` both projects
recorded the `expo-web-editor-gap` annotation. The Vite run needed `currentApiOrigin` to resolve the
harness's relative `VITE_API_BASE_URL=/` against the page origin; before that fix every Today row
crashed with `Failed to construct 'URL'`.

**Pending.** VoiceOver and the interactive back gesture on a physical iPhone are not automated and
remain pending owner evidence (physical device deferred).

## Browser route and release matrix

Use this table when choosing which screen to edit. **Local** means the browser opened from
`pnpm env:start` (Expo/Metro). **Release** means the configured production web/PWA artifact and
normal Tauri release, both built by Vite from `apps/web`. Plain `pnpm dev` also starts Vite.
In the Expo host, the web shell resolves sign-in, setup and matching `?navigation=` section pages
before selecting a workspace body. “Web” in the local column means that Metro renders the existing
web UI. The iPhone router has its own entry and is outside this matrix.

| Browser URL | Local route body | Vite release behavior | Evidence needed to retire the web path |
| --- | --- | --- | --- |
| `/today` | Expo Today | Web Today | Compare commitments, card actions and navigation after direct entry and reload on the Expo export. |
| `/messages`, `/agent-chat` | Expo manager conversation. The shell also supplies its docked presentation. | Web Messages (demo or account conversation) at `/messages`. The workspace wildcard sends `/agent-chat` to Today. | Verify both URLs, back navigation, draft continuity across docked/full-screen chat, and sign-out cleanup. |
| `/reviews`, `/{calendar,mail,tasks,finances}/decisions` | Expo queues | Demo accounts see demo decisions. Other accounts go to profile settings from `/reviews`, or the workspace with `?review=open` from its queue. | Verify account-specific entry, deep-linked decisions and return after an action. Resolve which release redirects remain supported. |
| `/calendar` | Expo for every valid destination except `review`, parsed by the shared Calendar destination: day, agenda and `view=next` (the today answer, NOH-187) on the iPhone screen, week and month on the DOM grids (`features/calendar/grid.web.tsx`), and bare Calendar on Week in wide windows and Next in narrow ones unless the account chose a preferred view (a dated address without a view keeps the account's view preference or the viewport). `follow` and `weekends` are kept across views. Grid moves use the shared revision and one Sonner toast with Undo. A repeating event opens in Expo like any other record; edits go through the shared occurrence contract (`@personal-os/client-features/calendar`, NOH-150). `review` and unmodeled keys use Web. | Web Calendar | Export-host acceptance of the grid (keyboard, drag, default layout); then package 32 deletes the web grid. |
| `/tasks`, `/reminders` | Expo for supported canonical filters, sorts, details, container views, archive and valid detail links. Archived List and Project links (`?archive=list|project`) open read-only. Web takes other shapes, e.g. `?review=open`. | Web Tasks or Reminders | Exercise remaining archive/review links, legacy query normalization and selected task/reminder identity on reload. |
| `/tasks/views`, `/tasks/lists`, `/tasks/projects` | Expo with no query. A query returns control to Web. | Workspace wildcard redirects to Today for these paths. | Verify direct entry, directory selection and query-bearing links, with an explicit destination for unsupported variants. |
| `/mail` | Expo for every destination the shared Mail parser accepts: account(s), mailbox, thread, search up to 200 characters, unread and snoozed/sent/starred/drafts views, new compose, reply compose in an open conversation, and `layout=desktop`. Legacy spellings and mixed filters such as unread + starred are canonicalized by a history replace. Windows wider than 900px open the list + reader split when Mail has at least 720px beside the sidebar and agent chat, unless the account's conversation layout is `single`; `layout=desktop` forces it. The iPhone filter line (view across inboxes), managed-list chips and a floating compose action replace form fields; the workspace header owns search. Managed pages, review overlays, reply compose with no thread and longer searches use Web. | Web Mail | Verify the desktop layout, account-scoped bookmarks, reply/draft state and back navigation. Preserve handling for malformed or contradictory filters. |
| `/finances`, `/finances/chat`, `/finances/accounts` | Expo for bare overview and chat, and accounts with optional `accountSearch`. Extra/repeated keys, chat message references and review links use Web. | Web Finance | Verify account search, referenced conversations, and review/recovery links with their original account and item selected. |
| `/finances/spending`, `/finances/plan`, `/finances/assistant` | Expo spending accepts today/week/month/custom and Summary/Transactions. Plan accepts Budget/Cash flow/Wealth. Assistant accepts For you/Conversation/Activity. Other keys or values use Web. Other Finance subpaths, e.g. `/finances/transactions`, also use Web except the explicit decision queue. | Web Finance, including legacy Finance redirects | Verify expanded layouts, bulk actions, specialist subpaths and their query state before removing each guard. |
| Native-style detail links | Expo owns the exact task, calendar-event and finance paths in the [layout allowlist](../../apps/mobile/src/app/_layout.web.tsx), including `/task-editor`, `/calendar-event-edit` and `/finance-transaction`. | These top-level paths reach the workspace wildcard and redirect to Today. | Verify direct entry with valid, missing and stale IDs, then return to the originating list. |
| `/settings` | Expo Settings screens beside the browser Settings list for every page and subpage with an iPhone screen (NOH-158); setup, the desktop pages, non-rule review tokens and unmodeled keys use Web | Web Settings | Export-host acceptance of each page (direct entry, reload, back, Sonner feedback), then package 32 deletes the web page. |
| `/setup`, sign-in and recovery | Web setup and session gates | Same web screens, including the return URL after login | Verify unfinished-account redirects, recovery and return to the requested URL. |
| Legacy review, messages and settings URLs | Web redirects, e.g. `/mail/review`, `/tasks/messages`, `/finances/profile`, `/activity` and `/automations` | Same redirects | Verify item IDs, workspace context, search parameters and fragments at the final destination. Keep aliases for existing bookmarks. |
| Public landing, `/downloads`, public docs and unmatched URLs | Web entry handles landing and downloads. The public generator writes the documents, landing and skill files into both the Vite build and the Expo export (NOH-159). Unclaimed workspace URLs use the compatibility wildcard. | Vite serves the landing page, downloads UI and generated documents. Unmatched authenticated workspace routes redirect to Today. | Verify direct requests for each public artifact and the authenticated wildcard on the Expo release host. |

The [workspace switch](../../apps/web/src/app.tsx), [Expo layout](../../apps/mobile/src/app/_layout.web.tsx)
and four feature guards define dispatch. Each guard has positive and fallback cases alongside it:
[Calendar](../../apps/mobile/src/features/calendar/web-route.test.ts),
[Tasks](../../apps/mobile/src/features/tasks/web-route.test.ts),
[Mail](../../apps/mobile/src/features/mail/web-route.test.ts), and
[Finances](../../apps/mobile/src/features/finances/web-route.test.ts).
Update the affected row and guard cases together. Route parity allows a local fallback to retire.
Switching the shipping artifact also requires the export acceptance and release cutover below.

### Finance actions (NOH-155)

Finance writes in the shared Expo feature classify each failure by what it proves about the
durable record (`financeWriteFailure` in
[`mutations.ts`](../../apps/mobile/src/features/finances/mutations.ts)). One Sonner toast moves
from loading to that outcome:

| Failure | Proof | Feedback and recovery |
| --- | --- | --- |
| 401/403 `revoked` | Nothing written by nohmi | One shared sentence says permission to change finances has ended, and the record is read again. After a bank reconnect, the toast instead says the bank sign-in finished but nohmi couldn't record it, because Link already changed the bank side. |
| 409 `conflict` | A guard refused; nothing written | A revision conflict (one that reports `currentUpdatedAt`) names the changed record and shows the reread version. Any other conflict, such as reimbursement evidence on the transaction, keeps the server's reason, because a reread alone cannot resolve it. |
| 404/410 `gone` | The review or record no longer waits | Says it was already resolved or is unavailable. |
| Other 4xx `rejected` | Nothing written | Appends the server's reason. A retry is a new request. |
| Timeout, network, 5xx `unknown` | The write may have landed | The control stays locked until a fresh read. Idempotent writes (imports, reconnects, cash flow forms) keep their key, so the server answers a retry once. |

Mixed outcomes stay per record. Bulk categorization tallies records that were applied, sent to
review, changed elsewhere, not changed or unconfirmed. Only an all-applied batch is a success.
A double tap sends one request for review decisions, action-review approvals, bulk
categorization, imports and bank links.

These Finance writes offer no Undo, because none has a faithful client-side inverse:

- A review decision closes its case, and no API reopens one.
- A recategorization also changes the category's confidence and source. Restoring the name
  would not undo them.
- A CSV import cannot be removed as a batch.
- A bank connection exchanges a one-time token.

Server-prepared review batch corrections (`/v1/finances/review-batch-corrections`) remain the
only Finance undo, and they stay in the conversation surface.

The browser transaction ledger (`/finances/transactions`) is Expo's
([`ledger.tsx`](../../apps/mobile/src/features/finances/ledger.tsx),
[`ledger-url.ts`](../../apps/mobile/src/features/finances/ledger-url.ts)). Its address is its
state: search, posting state, the filter sheet, the date range and the sort are read from the
web ledger's own keys, checked against the API's transaction query schema, and every change writes
the canonical address (search and filter-sheet edits replace the entry; chips, segments and
column sorts add one). Wide windows draw Date, Merchant, Category, Account and Amount columns;
narrow ones the iPhone rows. A row adds `transactionId`, which opens the transaction over the same
ledger. The ledger only reads and navigates, so it raises no action feedback of its own. Imports,
checks, setup tasks, exact Spending evidence, merchant filters, cards and grouping stay on the
web ledger through **Detailed view** (inventory I-3).

Provider linking on iPhone is native and has no web handoff. Plaid Link opens in the app. A
bank's OAuth return arrives on `/plaid/return`, an association-file path. It resumes the open
SDK session. The app opens no screen and never reads its parameters
([`links/parse.ts`](../../apps/mobile/src/features/links/parse.ts) `handoffPaths`). The server
exchange or reconnect verification confirms the outcome.

The browser's Expo renderer has no Plaid module, because `canLinkBank()` is true only on iPhone.
It offers no connect or reconnect control, and this is the one intentional Finance handoff:

- **Destination:** the **Detailed view** link to `/finances/accounts?layout=expanded`. The
  Finance guard keeps that address on the compatibility renderer.
- **Context:** the current path and query, with `layout=expanded` added. Web Finance offers
  Plaid there, in the add-account dialog and on each account that needs sign-in again.
- **Return:** the same expanded accounts page, refreshed after the exchange. Removing
  `layout=expanded` returns to the Expo accounts view with the original `accountSearch`.

## Local demo

The worktree runtime runs Metro from `apps/mobile` on its assigned loopback origin.
The browser uses the signed-in web shell for the rail, preview and docked manager.
Expo Router supplies Today, full-screen manager chat, Tasks and Reminders, the Mail reader
and composer, Calendar day and agenda views, supported Finance views, native detail links,
and the four workspace decision queues. The route guards preserve advanced browser layouts
and unsupported query options. Both chat presentations share the account’s conversation,
draft and native feature cache. Browser requests use the account cookie. The desktop demo
uses the native HTTP and Keychain bridge, and iOS uses its secure native session.
Direct URLs, reloads, and links from compatibility pages can enter the shared routes.

- `apps/mobile/src/app/_layout.web.tsx` supplies an Expo Router slot for migrated
  paths. The shell mounts the slot after its account and setup checks. Folder navigators
  retain the active URL while the compatibility UI is visible. Inactive Expo screens stay unmounted.
  `+not-found.web.tsx` leaves unknown paths to the compatibility router.
- `apps/web/src/web-root.tsx` owns the host-independent provider tree (motion, query client,
  router, desktop overlays). The Vite entry (`main.tsx`) and the Expo host both render it, so the
  two bundles cannot drift. The Vite entry registers its shipping PWA worker. The Expo export generates a separate browser-only worker.
- `apps/web/types/expo-host.d.ts` is the typed boundary: the Expo project type-checks against the
  declaration instead of compiling web sources with mobile compiler options.
- `apps/mobile/web-host/` teaches Metro what Vite already does: the `@/` alias and NodeNext `.js`
  specifiers (`resolve.cjs`), one React copy per bundle, `import.meta.env` mapped to Expo values
  (`import-meta-env.cjs`), Tailwind through PostCSS (`postcss.config.mjs`), Geist font URLs
  (`font-urls.mjs`) and the same-origin `/v1`, `/health` and `/mcp` proxy in development
  (`dev-proxy.cjs`). Native platforms resolve the web host to an empty module, so the DOM UI
  never enters the iOS bundle.
- `apps/mobile/scripts/sync-web-public.mjs` refreshes generated assets in `apps/mobile/public/`.
  Put shared assets in `apps/web/public/`. Sync keeps the Expo `index.html` and records the
  hashes of matching assets and installed fonts in the ignored `apps/mobile/.expo/web-public.json`.
  It removes retired files only when they still match the previous record. Unrelated files,
  edited copies and unknown leftovers from before tracking survive. A conflicting local file
  stops sync. Review that file and move any local work outside the public directory before
  retrying. Files kept in the public directory may be served or included in an export.

Environment mapping: `import.meta.env.DEV`/`PROD`/`MODE` follow `NODE_ENV`; `VITE_<KEY>` becomes
`EXPO_PUBLIC_<KEY>` (for example `EXPO_PUBLIC_API_BASE_URL`). An unmapped key fails the build.

Vite remains the production builder for the PWA, the Tauri desktop shell, Docker images and
Playwright acceptance. Nothing in deployment reads the Expo web export yet.

### Running it

```sh
pnpm env:start                                  # worktree-owned Expo, API, MCP and database
pnpm --filter @personal-os/desktop build:expo-demo  # local macOS app bundle with Expo assets
pnpm --filter @personal-os/mobile web          # standalone Metro with its configured proxy targets
pnpm --filter @personal-os/mobile export:web   # static export in apps/mobile/dist
```

`PERSONAL_OS_WEB_API_PROXY_TARGET` (or the existing `VITE_PROXY_API_TARGET`) points the dev proxy
at another API; `PERSONAL_OS_WEB_MCP_PROXY_TARGET` does the same for MCP. A static host for the
export must serve `index.html` for unknown paths, as nginx already does for the Vite build.

The desktop demo uses a separate bundle identifier and the current worktree’s
loopback origin for a fresh native profile. It runs a clean Expo export before
packaging the unsigned debug app. The normal desktop build continues to use
its existing release configuration.

Run `pnpm test:e2e:expo` with Docker available to exercise the Metro workstation on
desktop and phone Chromium. The harness creates its own PostgreSQL container and
seeds demo and QA accounts. Each viewport signs into its assigned account through two
independent browser sessions, pins a
dashboard card, opens a task from Today and returns, and records a decision deferral
through the real API. The test has no Claude dependency. `pnpm test:e2e` continues
to use the shipping web renderer.

### Export host for browser acceptance

`PERSONAL_OS_E2E_RENDERER=expo-export` runs Playwright against the static Expo web export
instead of Vite or Metro. `e2e/serve.ts` starts the same PostgreSQL container, migrated
archive, API and seeded QA accounts as the Vite suite, runs `export:web --clear` into
`apps/mobile/dist`, and serves it from `e2e/export-host.ts` on `http://127.0.0.1:5184`
(API on 8807). Docker is required. The renderer-neutral journey is
`e2e/release-host-journey.spec.ts`: sign in, open Today, load and reload
`/settings?page=security` directly (Expo's Security screen on the export, web Security on Vite),
then sign out and confirm the session is gone.

```sh
pnpm exec playwright test e2e/release-host-journey.spec.ts             # Vite
PERSONAL_OS_E2E_RENDERER=expo-export \
  pnpm exec playwright test e2e/release-host-journey.spec.ts           # Expo export
```

Set `PERSONAL_OS_E2E_EXPORT_DIR=<dir>` to serve an existing export without rebuilding.
That export must have been built with `EXPO_PUBLIC_API_URL` and `EXPO_PUBLIC_APP_URL` set
to the harness origin. For an unstamped local `export:web`, set the shell flag as it was
at build time. Only a local 404 for `/release.json` allows that fallback. A present stamp
must be valid and identifies the shell even when the local flag differs. CI sets
`PERSONAL_OS_E2E_CI_CANDIDATE=1` to require the stamp.
Any other spec can run with the same variable. Specs that branch on
`renderer !== "vite"` treat the export like Metro.

The host answers static requests by the delivery contract in
`apps/web/src/features/public-site/static-output.ts`, which models `deploy/nginx.conf` behind
`deploy/mac-mini/gateway.conf` (`productionGaps` is empty). Extensionless
unknown paths return `index.html` with `Cache-Control: no-cache`. A missing path with a file
extension, a missing `/.well-known/` file, and a missing file under `/assets/`, `/skills/` or
`/_expo/` is a real 404, never the shell. Files under those three trees are
`public, max-age=31536000, immutable`. A directory page without its trailing slash gets nginx's
relative 301 (`/privacy` → `/privacy/`). MIME types come from the nginx 1.29 image plus
`.webmanifest`, `.md`, `.yaml` and `.ttf`. The apple-app-site-association file is JSON,
`/health/live` is answered locally, and every response carries `nosniff`, `no-referrer` and
`Permissions-Policy`. A spec test asserts these rules.

Deliberate differences from production, for the performance and public delivery work:

- `/v1` and `/health` are proxied on the same origin, as in the Vite suite. Production
  calls the API on its own origin (`VITE_API_BASE_URL=https://nohmi-api.coopersully.me`).
- The host applies the same contract as production nginx. The release wiring (NOH-164) closed
  the four former `productionGaps` (no `/_expo/` immutable location, a shell fallback for
  missing extensioned files, security headers lost to per-location `add_header`, the stock
  MIME table); `deploy/check-static-output.mjs` fails if the list is ever non-empty again.
- No TLS, HSTS, compression, ETag or Cloudflare edge. Transfer and timing figures from this
  host are not production figures.
- The export registers its service worker. Each Playwright test uses a fresh context, so
  no worker or cache carries over between tests.

### Public site in the export

`apps/web/scripts/generate-public-documents.tsx` renders the landing, the public documents and
the legacy guide redirects without a bundler. Vite runs it with no arguments (documents into
`apps/web/public`, the landing into `.public-site`). `export:web` runs it twice around the
service worker step:

1. `--export <dir>` writes the documents linked to the export's own compiled stylesheets, puts
   the landing and its search metadata from `apps/web/index.html` into the export shell, and
   copies `skills/nohmi-setup` to `/skills/nohmi-setup/<version>/`.
2. `--describe <dir>` fails when the association file, robots, sitemap, web manifest or a
   manifest icon is missing or a file has no owner, then writes `/static-output.json`: each
   file with its owner, size, digest, type and cache rule; the expected response for every
   public route; the security headers; and the production gaps.

`pnpm exec tsx e2e/compare-static-output.ts <vite-dist> <expo-dist>` serves both outputs through
the export host and compares status, type, cache, location and meaningful content route by route,
then checks the new output against `e2e/fixtures/static-output-responses.json`
(`--write-fixture` records it). `e2e/public-documentation.spec.ts`, including the guide's phone
task preview, passes on the export host. On the NOH-159 candidate the only differences are the service
worker name (`/sw.js` → `/expo-sw.js`) and none in public content; full-page screenshots of
the landing and all eight documents match pixel for pixel in light and dark at 1280 and 390
wide. The export now serves Baskervville from `/fonts/baskervville/`, which Metro had left
pointing into `node_modules`.

### Vite worker handoff and critical precache (NOH-160)

The Vite PWA registers a Workbox worker at `/sw.js` and serves app navigations from
its precached `index.html`. If an Expo deployment omits `/sw.js`, `deploy/nginx.conf`
returns HTTP 404 for that missing asset. Legacy hosts could return an HTML shell with
HTTP 200 instead. Both responses fail the browser's script update and leave Vite in
control. `e2e/check-pwa-upgrade.mjs` checks both cases.

**When the update takes effect.** The export writes `apps/mobile/web-host/retire-vite-worker.js`
to `/sw.js`. It lets the browser wait until every tab and installed app window controlled by
the old worker has closed. This matters because the Vite `autoUpdate` client reloads a tab
when an updated or external worker activates. Even without an explicit navigation, immediate
activation could discard changes typed while a save was in flight.

While the update waits, Vite keeps its cached shell and open documents. A reload can still
open Vite. Save outstanding work and close all controlled tabs and windows to finish the
handoff. On activation the retiring worker removes only `workbox-*` caches and unregisters.
It has no fetch handler or network install step. The next online visit loads the Expo
document and registers `/expo-sw.js`. An interrupted update leaves the old shell in place
for a later retry. An interrupted Expo install retries on the next online load.

An Expo document can open beside an existing Vite tab.
`apps/mobile/web-host/register-pwa.js` leaves an installing or waiting `/sw.js` alone.
When Vite is active it requests the retiring `/sw.js`, replacing a waiting
`/expo-sw.js` from an earlier attempt. That page never overwrites the retirement with
an Expo registration, even if the update fails, becomes redundant or takes longer than
ten seconds. A pending retirement is quiet. Failed registration lookups, registration
attempts and cache cleanup produce fixed warnings without URLs or cache names.
Cleanup failure still allows unregistration. If unregistration fails, the activation
handler reports a redacted error.

**What the rehearsal covers.** `e2e/check-pwa-upgrade.mjs` uses fixture shells with
the installed Vite registration client and the export's worker scripts. The fixture
serves a synthetic Expo document at `/about` to bypass the Vite navigation fallback.
The real `/about` is generated static HTML. The rehearsal holds a save
open, types a newer change, advances the browser clock past the former deadline
and checks that the first tab kept its edit and completed just one save. It also verifies
Web Storage, IndexedDB and unrelated caches across the handoff. Closing a tab does not
save its in-memory changes. Real client journeys and rollback remain cutover gates.

**Private responses.** The Expo worker answers only exact, query-free paths in the export's
file list and never stores documents; navigations are network-only with the offline page as
the failure fallback. `/v1`, `/mcp`, `/health`, `/.well-known`, public documents and
`verifyEmail`/`resetPassword` links are not intercepted at all. Unit tests cover API, OAuth
callback, sign-out, MCP and recovery paths in `cors`, `no-cors` and `navigate` modes.

**Critical precache.** The page registers the worker after `load`, and the worker reads
content-hashed `/_expo/static/` files with the default HTTP cache mode, so the scripts and styles
the page has just loaded install without a second download. Unhashed shell files are fetched with
`cache: "reload"`. The install list is the HTML's scripts and styles plus the offline page, the
icon it shows, the manifest, the registration script and the tab icons. Fonts, install-only
icons (512 px, maskable, Apple touch), route chunks and images are cached on first use: the
offline page uses none of them and no document is served from the cache. Measured on the
NOH-159 export in Chromium, served with ETags:

| File | Raw bytes | gzip -6 |
| --- | ---: | ---: |
| `/_expo/static/js/web/__common-*.js` | 6,538,070 | 1,644,995 |
| `/_expo/static/js/web/entry-*.js` | 1,121,553 | 295,037 |
| `/_expo/static/css/styles-*.css` | 397,561 | 67,394 |
| `/_expo/static/js/web/__expo-metro-runtime-*.js` | 3,751 | 1,554 |
| `/_expo/static/css/cursor-*.css` | 2,154 | 704 |
| `/icon-192.png` | 15,004 | 14,931 |
| `/favicon.ico` | 14,510 | 4,352 |
| `/favicon-32.png` | 1,282 | 1,305 |
| `/icon.svg` | 1,585 | 777 |
| `/offline.html` | 705 | 477 |
| `/manifest.webmanifest` | 681 | 319 |
| `/register-pwa.js` | 1,837 | 901 |

| Worker install | Files installed | Network bytes the install fetched |
| --- | ---: | --- |
| Before (all 18 files with `cache: "reload"`) | 18 | 8,298,353 raw in 19 full responses (about 2.1 MiB gzip) |
| After, `/_expo/` served `no-cache` (production today) | 12 | 49,545 raw in 8 full responses plus 5 bodyless 304s |
| After, `/_expo/` served immutable (the NOH-164 target) | 12 | 49,545 raw in 8 full responses; hashed files come from the HTTP cache |

The page's own first load is unchanged (about 8.4 MB raw). The 8 full worker responses are the
7 unhashed shell files and one file the claimed page requested on demand. Only Chromium was
measured; WebKit and Firefox HTTP cache reuse by the worker is unverified.

### Release wiring

`pnpm build:web-release --target <e2e|production|local> [--output <dir>] [--env-file <path>]...`
(`scripts/build-web-release.mjs`) builds an Expo web export with `.env` loading off. Only
`e2e` defaults the three public settings `EXPO_PUBLIC_API_BASE_URL`, `EXPO_PUBLIC_API_URL`
and `EXPO_PUBLIC_APP_URL` to the export test host. The API base can be empty for same-origin
requests. For a non-production parity build, set `EXPO_PUBLIC_PERSONAL_OS_EXPO_SHELL=1` to
select the native shell. Production rejects this opt-in and requires a full commit SHA from
`--revision`, `PERSONAL_OS_RELEASE_SHA` or the checkout's `HEAD`. Other builds can use `local`.

The version 2 `/release.json` records the revision, target, channel (`web`), renderer
(`expo-export`), shell (`web-compat` by default or `expo-native`), public configuration and
two SHA-256 digests. The configuration digest covers sorted entries. The artifact digest
covers sorted relative paths and their file hashes, including binary assets. It excludes
`release.json` and `static-output.json` to avoid circular hashes. The public generator then
lists the stamp in `static-output.json`. The build runs `scripts/check-web-release.mjs` with
each `--env-file` and fails on any of the following.

- An invalid stamp, unexpected configuration key, missing required setting, shell mismatch
  or digest that disagrees with the configuration or payload.
- A symlink or another entry outside regular files and directories. The digest and scan
  use the same file list so the host cannot serve a linked file that escaped inspection.
- A value of any non-public key from a `--env-file`, URLs included (a webhook URL is a
  credential), or a recognizable credential, in any text file. Only `EXPO_PUBLIC_*`,
  `VITE_*`, `*_ORIGIN(S)` and the listed public origins and OAuth redirect addresses are
  exempt, along with short values and plain paths.
- A literal native-only module load (`requireNativeModule("…")`, `requireNativeView("…")`,
  `getEnforcing("…")`, the Plaid SDK) in a script.
- A Tauri plugin other than the IPC bridge (`app`, `event`, `image`, `resources`, `webview`,
  `window`) and `opener`. The shared web UI loads those behind `isTauri()`, and the desktop shell
  packages this same output, so they belong to its target; anything else is a wrong-platform
  module.

`node deploy/check-static-output.mjs <output>` serves an output with `deploy/nginx.conf` in the
production nginx image and checks every file, every contract route and the worker scripts
(`/sw.js`, `/expo-sw.js`, `/register-pwa.js`: JavaScript, `no-cache`, 404 when absent) for
status, type, cache rule, redirect, bytes, the security headers and the absence of
`Clear-Site-Data`. `pnpm test:web-release` covers both checks.

The Dockerfile `web` image serves the stamped export by default (`WEB_OUTPUT=export`); the
`web-export` stage can be replaced with an existing output through
`--build-context web-export=<dir>`. `deploy/mac-mini/build.mjs` pins `WEB_OUTPUT=vite` and
passes the revision, so production keeps the Vite output until the cutover is approved.

CI builds one export per run in **Web release candidate**, checks nginx delivery and compares
the image's stamp with the uploaded candidate. Shard 1 of each browser project downloads that
output and runs `node scripts/check-web-release.mjs <output-dir> --ci-candidate`. It requires
target `e2e`, revision `GITHUB_SHA`, an empty `EXPO_PUBLIC_API_BASE_URL` for same-origin
requests and exactly `http://127.0.0.1:5184` for both public URLs. Then `release-host-journey`
and `public-documentation` run against `PERSONAL_OS_E2E_EXPORT_DIR`. The browser compares
the served shell identity with the sign-in control and exercises signup and an authenticated
deep link. The Mail journey creates a temporary draft on the isolated API, restores two
pending markers and clicks **Check again**. It blocks and counts send attempts, requires a
new revision with the same content and checks that the other draft and marker survived.
This tests recovery within the export. The old-tab rollback uses a simulated write on fixture
builds. Rollback across identified candidates remains open. The standard matrix runs on Vite.

**macOS package (Intel, unsigned)** packages the separate Expo desktop export with
`tauri build --bundles app --no-sign`. It remains a reporting job. Promotion requires
a green history and adding the job to `jobIds` in `.github/scripts/ci-scope.mjs` and
the ship-it `FULL_SOURCE_JOBS`. Signed packaging stays in `release.yml`.

**Windows disposition: deferred.** `release-windows.yml` (manual dispatch, signed NSIS) keeps
building from the Vite output. It moves to the candidate with the cutover, when it can consume
the same export as the macOS job; until then no Windows artifact is built from the Expo export
and the CI desktop matrix still compiles the Windows shell against Vite.

`pnpm test:pwa-upgrade` runs the Chromium rehearsal on fixture builds in the first desktop
shard. It holds an Expo tab open during rollback to Vite, simulates a queued write whose
acknowledgment is lost, checks its receipt and verifies one submission. The Vite composer
tests separately cover a reopened draft's revision conflict and successful save before send
confirmation. Repeat the rollback on identified builds before cutover.

### Expo-native browser shell (NOH-140)

Expo-owned routes used to render inside the web shell from `apps/web/src/app.tsx`, which cost
every Expo route about 830 KiB gzip of web code (see `web-performance-baseline.md`). With
`EXPO_PUBLIC_PERSONAL_OS_EXPO_SHELL=1` at export time, the browser opens every document in the
Expo-native shell in `apps/mobile/src/features/shell`. It is off by default: turning it on failed
browser acceptance ([NOH-237](https://linear.app/nohmi/issue/NOH-237)). The sign-in screens now
carry the web policy links, registration and setup are drawn by the shell with the web's history,
and connector returns to `/setup` land there (see below). What still blocks the default is listed
under "Before the shell becomes the default". Without it every document uses the compatibility
web host (`navigation/compat-web-host.tsx`, itself loaded on demand). The Mac app's own build turns
the shell on (see "Mac app renderer" below). The measurements for this wave
(`e2e/perf/results/noh-140-shell-{before,after}.json`) were taken with the shell on.

- **Entry.** `_layout.web.tsx` dispatches the document's entry once (legacy links become
  canonical, invalid links carry their notice) and renders `ExpoBrowserShell` around the routed
  `Slot`. Expo Router is the only history owner.
- **Session gates** (`gate.ts`, `browser-shell.tsx`): a cookie session with the iPhone session's
  surface (`browser-session.ts`), so features read `useAuth()` unchanged. Public web pages (`/`,
  `/downloads`, `/dev/errors`) open without waiting for the account. Signed out, every other
  location goes to `/login?next=…` through `signInHref`; a signed-in visit to a sign-in or
  registration screen returns to `navigationReturnTarget(next)` (an Expo route or a web page) or
  Today. An unfinished account goes to `/setup`. Also: verify-email and reset-password screens,
  account recovery for an unreachable account (and after a failed revalidation on focus), the
  themed `AppToaster`, the document theme, and the signed-out reset (manager draft, recovery
  state and web cache).
- **Signed-out screens** (`session-screens.tsx`, `registration.tsx`, `policy-links.tsx`): every
  signed-out screen links to About, Docs, Support and the four policies, as the web `AuthFooter`
  does; they open as documents. `/signup` redeems an invitation (code checked on leaving the
  field and again before submitting, corrections beside the fields, one Sonner toast for
  creating the account) and signs in as the new account through `session.register`. Moving
  between `/login` and `/signup` pushes a history entry and keeps the query, so Back and the
  return target work as on the web.
- **Account setup** (`account-setup.tsx`, `setup-steps.ts`): `/setup` is drawn full screen by the
  shell for any signed-in account, outside the workspace frame, and it never loads the web host.
  It follows the web sequence (welcome, workspaces, email verification when Calendar or Mail
  needs it, Google, Apple, Finances, ready), saves each step through `PATCH /v1/setup`, and leaves
  only once the saved account says setup is complete or dismissed, so the gate never sends it
  back. `?replay=1` from Settings replays it for a finished account, saving only the workspace
  choice and keeping the tab-local cursor under the web key (`nohmi.setup-replay.<user>`). Google
  authorization returns to `/setup`; the returned `connection_attempt` (re-read each second while
  pending, up to 30 s) or `connection_result=restart_required` is reported in one Sonner toast,
  and the parameters are dropped from the address. All feedback is Sonner; successful saves are
  silent.
- **Frame** (`shell-frame.tsx`): at 768 px and wider, a rail in iPhone workspace order with
  Messages and Settings, the workspace's page sidebar (the iPhone dock's pages, the Finance
  unread count, Mail Decisions once a steward is active), and the iPhone workspace header as the
  app bar (switching, search, account). Narrower: the iPhone header and page dock. Every shell
  navigation goes through `shellNavigate`, which applies the central dispatch before
  `router.push`/`replace`.
- **Docked manager** (`manager-pane.tsx`): at 1024 px and wider, the Expo manager conversation is
  docked beside the routed screen, outside the `Slot`, so its draft and scroll position survive
  workspace changes. The app-bar toggle hides or shows it and remembers the choice under the web
  shell's `agent-chat-hidden` key; narrower, the toggle opens `/messages`. The conversation
  screens themselves (`/messages`, `*/messages`) show no pane. While it is open,
  `ManagerPaneVisibility` lets Today leave its decision preview to the pane.
- **Web fallback.** A location `owns` rejects renders `@personal-os/web/expo-host` loaded with
  `import()` on first use, so its code stays out of the Expo route bundles. The web host gets a
  controlled location (`router` prop: Expo's location in, every navigation out through
  `shellNavigate`), so back/forward, reloads and sign-in return work across the boundary. It
  keeps one web query client per account (cleared when the account ends or changes), reports its
  own sign-out back to the shell's session, and shows the same Expo conversation in its manager
  pane.
- **Entry preload** (`route-preload.tsx`, `web-host-loader.ts`): while the session check runs,
  the shell starts loading the entry's route modules (the navigator's focused path) or, for a web
  entry, the web host. Otherwise the route module would start loading only once the account
  opens, and React's 300 ms Suspense fallback throttle would hold the screen back after it
  arrives. Every caller reaches the web host through `loadWebHost()`, never a static import, so
  Metro keeps it out of `__common`.
- **Renderer entry.** Expo web screens that still use `useRendererLocation`/`RendererLink`, or web
  components with tooltips, get `RendererContext` from the light `@personal-os/web/renderer`
  entry (controlled router, `TooltipProvider` and the web CSS). It never imports `web-root`.

#### Before the shell becomes the default

The flag stays off until these are closed or explicitly accepted:

- **Mail reader layout in the header** (NOH-237): not changed here. The web Mail page switches
  its workspace between the list and the reader (`mail-workspace--reader`,
  `apps/web/src/features/mail/mail.tsx` and `styles.css`), and the web chrome follows that state;
  `shell-frame.tsx` draws the same app bar and sidebar whatever the Mail page shows. It needs the
  Mail owner to define which header the reader gets at each width before the frame can follow it.
- **Bank connection during setup**: Plaid Link exists in Expo only on iPhone
  (`finances/plaid-link.ts`, `canLinkBank`), so the browser setup's Finances step lists connected
  institutions and says to connect a bank from Finances later, where the web step opens Plaid
  inline. A web Plaid Link for Expo (or the web button through a host export) closes this.
- **Sign-in return label**: the web login shows "After login: <destination>" with a clear button
  (`LoginDestination`); the Expo sign-in keeps the target but does not show it.
- **Browser acceptance**: rerun `e2e/expo-native-shell.spec.ts` and
  `e2e/release-host-journey.spec.ts` with the flag on, adding registration and setup journeys
  (sign-in to `/signup` and back, register to setup, Google return to `/setup`), then remove the
  web host's `/signup` and `/setup` paths with package 18's deletions (inventory, "Deletion and
  retention").

#### Mac app renderer (NOH-300)

Phase 3 for the Tauri shell. `apps/desktop/src-tauri/tauri.conf.json` now runs
`node scripts/expo-renderer.mjs build` (the Expo web export into `apps/mobile/dist-desktop`) and
packages it; `tauri dev` runs `node scripts/expo-renderer.mjs dev`, Expo's development server on
port 5173. The export is built with `EXPO_PUBLIC_PERSONAL_OS_EXPO_SHELL=1` (the Expo-native shell
in the window), `PERSONAL_OS_EXPO_DESKTOP=1` (no service worker, registration script, install
manifest or public site), `EXPO_PUBLIC_API_BASE_URL` empty and `.env` loading off. The renderer
reaches the API only through the native bridge, so no API origin is compiled in;
`EXPO_PUBLIC_API_URL` and `EXPO_PUBLIC_APP_URL` default to the hosted origins.
`expo-renderer.mjs check` rejects an export with the worker, the manifest, an inline script (the
release CSP is `script-src 'self'`) or no bundle, and `expo-renderer.mjs smoke` also starts the
export in headless Chromium with a stand-in native host and fails on any page or console error or
a window that never reaches the signed-out sign-in screen. CI's macOS desktop job runs `smoke`.
Production web is unchanged and stays on Vite.

**Startup TDZ in every Expo web export (fixed here).** From #627 (sonner-native 0.27 to 0.28)
every Expo web export, browser or desktop, shell on or off, threw
`Cannot access '_' before initialization` at startup and rendered nothing. sonner-native 0.28's
`swipe-utils` declares `export function elasticResistance` after the `getSwipeOffset` worklet that
uses it. The worklets 0.13 Babel plugin rewrites each worklet function declaration in place as
`const elasticResistance = factory(...)`, which is no longer hoisted, and a worklet's factory
reads its closure (`[getSwipeDirection, elasticResistance]`) when the module runs, so the earlier
worklet read the binding before initialization. `patches/sonner-native@0.28.0.patch` declares
`elasticResistance` before its first worklet user. Drop the patch when sonner-native or the
worklets plugin fixes the order; the smoke start catches a regression.

What the Vite renderer gave the Mac app, and where it lives now:

| Vite renderer dependency | Expo shell |
| --- | --- |
| `isTauri()` / `isDesktop()` (`__TAURI_INTERNALS__`) | `isDesktopHost()` in `features/shell/desktop-host.ts`, same marker |
| API origin and session (`desktopFetch`, Keychain) | `desktopHostFetch` through `desktop_request`; `desktop-settings-changed` and `desktop-session-invalidated` re-read the account |
| Server settings on sign-in and recovery (`DesktopSettingsPanel connectionOnly`) | The same web panel, embedded through the web host's `DesktopServerSettings` |
| Startup update gate (`DesktopStartupGate` in `WebRoot`) | `DesktopStartupHold` wraps the shell in the Mac app |
| `index.html#pet` and `index.html#ritual` windows (`WebRoot`) | `_layout.web.tsx` renders the web host's overlay directly, outside the shell |
| `nohmi://open`, tray, widget and notification actions (`useDesktopActions`) | `receiveDesktopActions` in the shell frame; the web host keeps its own for its pages |
| External pages (`@tauri-apps/plugin-opener`) | `openDesktopUrl` (`plugin:opener|open_url`) for policy links, Google authorization and the Apple password page; the capability adds the public site and the Apple page |
| Mac window controls (`nohmiGlass`, `nohmi-command`) | `mac-window.ts` and the shell frame (see `mac-liquid-glass.md`) |
| Service worker (`sw.js`, skipped inside Tauri) | Not in the desktop export |
| Desktop Settings pages (desktop, pet, wallpaper, notifications) | Web host fallback (I-3) |
| OAuth returns | Unchanged: authorization opens in the system browser and returns to the web app; the setup screen re-reads the attempt |
| `/dev/*` pages | `/dev/errors` is a public web page in the web host; the Vite-only design library is not in the export |
| Injected `VITE_*` globals | The web host's Metro `import.meta.env` bridge; `VITE_API_BASE_URL` still seeds the debug host's first server at Rust compile time |

Signed Mac builds pin `src-tauri/tauri.vite.conf.json` in both the `release.yml` workflow
and the `macos/scripts/release.sh` fallback. `scripts/signed-renderer.mjs` under
`apps/desktop` checks the overlay before keychain setup and checks the built Vite entry
before recording evidence. For each final DMG and updater archive it records the release
checkout revision, channel `mac-signed`, renderer `vite`, shell `web`, a digest of the base
and overlay configuration plus API origin, and the file name and SHA-256 digest. CI stores
the JSON files separately in `macos-provenance-<arch>` outside the updater signing inputs.
A receipt alone cannot verify what a person sees when launching the signed app.

Windows stays on Vite. The macOS CI desktop job checks the Expo desktop export and the
unsigned Intel job packages it. `pnpm --filter @personal-os/desktop build:expo-demo`
uses that renderer under the demo identity with the worktree's local API.

Before changing the signed channel, complete the packaged app checks in
`mac-liquid-glass.md` under “Expo renderer”. At an approved cutover, change both signed
selectors and their validation together, update the receipt to describe the new build and add
`apps/mobile/` to `affectsDesktop` in `apps/desktop/scripts/automatic-release.mjs`.

Capture the shell with `e2e/expo-native-shell.spec.ts`: set `PERSONAL_OS_E2E_SHELL_SHOTS=<dir>`,
`PERSONAL_OS_E2E_RENDERER=expo-export` and `EXPO_PUBLIC_PERSONAL_OS_EXPO_SHELL=1`. `e2e/release-host-journey.spec.ts` covers sign-in
return, a Settings direct link (entry, reload, back to another Expo route), a web-only Settings page
(Desktop App) and sign-out.

## Remaining phases

Each phase is its own PR and keeps Vite working until the cutover phase.

1. **Routes onto Expo Router.** Replace the React Router tree in `app.tsx` one workspace at a time
   (Today, Calendar, Tasks/Reminders, Mail, Finances, Messages, Settings, public pages) with Expo
   Router web routes that render the existing feature pages, and move `Link`/`useNavigate`/
   `useLocation`/`useSearchParams` callers onto an adapter over Expo Router. Exit: no
   `react-router-dom` import remains and deep links, redirects and search parameters behave the
   same in the Playwright suite.
2. **Shared modules.** Move host-neutral view models, query hooks and formatting from
   `apps/web/src/features` and `apps/mobile/src/features` into shared ownership where both
   platforms encode the same rule, per `code-placement.md`. Presentation stays per platform
   (DOM/Tailwind on web, native components on iOS) unless a component is genuinely shared.
3. **Web platform features on Expo.** Verify the exported offline shell on release infrastructure, migrate
   the generated public documentation pages and agent-skill files that `vite.config.ts` emits,
   and the Tauri desktop shell's dev server and `frontendDist` (done for local and CI builds in
   NOH-300; see "Mac app renderer").
4. **Acceptance on the Expo export.** Run the Playwright suite (`e2e/serve.ts`) against the Expo
   web build, including production style checks, and compare bundle size and load time with Vite.
5. **Cutover.** Point the Docker web image, deploy workflow, desktop release workflows and CI at the
   Expo export, then remove Vite and its plugins. This phase changes production and needs explicit
   approval.

## Known differences in phase 1

- The Expo web bundle also contains the native screens' lazy route chunks; migrated routes render
  the shared screens on web. Trim unused chunks when remaining routes have moved.
- The web UI runs on the Expo project's React version (19.3) in this target and on the web app's
  (19.2) under Vite until the cutover aligns them.
- Both clients declare TanStack Query `^5.101.2` and resolve 5.101.2. Keep Expo on React
  19.3.0 and TypeScript 6.0.3 for its native toolchain. Vite still resolves React 19.2.7 and
  uses TypeScript 5.9.3. Changing the production renderer or moving the API and desktop tools
  to TypeScript 6 needs separate validation. When Vite retires, verify those consumers and
  consolidate React and TypeScript at the root.
- A browser Expo export includes the shared installation manifest, content-versioned static assets and an offline page with a retry link. OAuth callbacks and API requests use the network. Metro skips registration and removes an earlier Expo worker on the same origin. The Tauri build excludes the worker.
- Run `pnpm --filter @personal-os/mobile export:web` followed by `pnpm test:expo-pwa` to verify installation, offline navigation, reconnection and private API isolation against the local export in Chromium.
- Run `node e2e/check-pwa-upgrade.mjs` (no build needed) to rehearse the Vite `/sw.js` handoff: stuck-shell control, interrupted handoff, offline and reconnect, preserved Web Storage, IndexedDB and app caches, private API isolation, an interrupted Expo install, and an in-flight Vite edit beside an Expo tab. The rehearsal checks the upgrade after closing both tabs.

### Local manager host

Run `python3 scripts/dev/local-demo-claude.py` on the Mac after starting the worktree
and signing in to the Claude CLI. Leave it running to answer pane messages and check the
dashboard hourly, or use `--chat-only` when Claude Desktop owns the hourly schedule. Use `--routine` for a single hourly invocation or `--once` for one
pending message. While the computer is asleep, messages remain queued in PostgreSQL.
The first check at or after the configured morning hour (8 am by default) in the demo account’s planning timezone publishes the morning board.
Sunday includes the previous completed week. Later checks consider changes to the current board.

The adapter authenticates the seeded fictional user at the exact loopback worktree origin.
Host claim and completion require an additional worktree credential. The API stores each
message in the canonical Texting transcript on a disconnected fixture connection. A short-lived
scoped token publishes Today and reads permitted domains. Specialist consultations use separate
requests, target-specific grants and model invocations. The Claude CLI runs in a temporary
directory with tools disabled and receives only the supplied records. Host failures remain
visible in the conversation. An expired claim can be recovered. The local path has no SMS
provider submission or delivery receipt. A running CLI host and a Claude Desktop scheduled
routine have separate lifecycle and verification requirements.
