# QA fixture accounts

nohmi keeps a deterministic set of local-only QA personas in the repository. The
loader replaces only the accounts named below, so rerunning it refreshes relative
dates and restores a known state without deleting ordinary local users.

## Load or inspect fixtures

```bash
pnpm fixtures:list
pnpm fixtures:load
```

`fixtures:load` starts the repository PostgreSQL service when necessary, applies
pending migrations, and recreates every named fixture. It is safe to rerun.
Loading into a non-loopback database is refused unless
`QA_FIXTURES_ALLOW_REMOTE=true` is explicitly set for an intentional disposable
QA environment.

### Finance verification in an isolated database

Run `pnpm qa:finance` from the repository root with Node 22, pnpm and a running local
Docker daemon. The command uses a disposable PostgreSQL 17.5 container and ignores
`DATABASE_URL`. It loads the complete catalog, checks each fixture password against
the saved user, reads setup, Forecast and Glance, and prints one row per user.
It leaves worktree data alone. No provider credentials or remote services are required.

| Command | Checks |
| --- | --- |
| `pnpm qa:finance --strict` | Require every named role, run startup repairs, repeat cash-flow discovery and rerun import maintenance. Check pay decisions, dates, amounts, statement matches, period totals and each recovery reason. |
| `pnpm qa:finance --strict --calendar` | Repeat in one database on Dec 12, 2026, Jan 1, 2027 at 00:01 in New York, the Mar 14, 2027 DST transition and Feb 29, 2028. |
| `pnpm qa:finance --quick --strict` | First run the focused fixture, domain, mobile setup, recurring payment, payday and Glance tests with a single Vitest worker. Add `--calendar` to follow them with all four dates. |
| `pnpm test:e2e:finance` | Sign in as all 20 users on Expo web at desktop and phone widths. Check ownership, setup, payroll decisions, balances, recovery and reviews. Install Chromium once with `pnpm exec playwright install chromium`. The suite starts its own local API, Expo server and disposable database. |

The calendar run reloads each date from scratch. The fixture clock integration test
also advances an existing demo across DST and the year boundary, preserving edits,
a paused stream, sessions and other owners. For UI testing, use `pnpm fixtures:load`
in a disposable worktree and follow the [Finances runbook](../../.agents/skills/personal-os-qa/references/finances.md).
The command alone does not verify device behavior, connection recovery or delivery by a real bank.

### Automatic local Finance activity

The worktree Compose API opts into `QA_FIXTURE_CLOCK=true`. On startup and every
minute it catches the full demo's Finance ledger up to the current date in
America/New_York. It appends deterministic fictional daily purchases and the original
reviewed 1st/15th payroll while that schedule remains active. It fills missed
days in batches of 31, extends complete coverage only through yesterday, and carries
the latest active budget/limits into a new month with a canonical monthly baseline
confirmation. Spending rechecks its clock and data every minute and on focus, so an
open relative range can cross midnight without a reload.

This is local fixture infrastructure, not a production maintenance capability.
It refuses production mode and non-local databases, requires the exact full-demo
ID/email plus an original seeded transaction, and leaves all other personas alone.
It never reloads fixtures or replaces users, sessions, existing transactions or edits;
account balances remain the manually recorded fixture snapshots. Calendar, Mail and
Task story dates still refresh through the explicit fixture loader.

The API owns the local database handoff. Stable IDs, insert-on-conflict behavior and
a transaction-scoped advisory lock make retries/concurrent starts idempotent. Successful
days are cached only in process; PostgreSQL records recover the clock after restart.
Failures are logged and retried next minute. Month qualification uses the normal
prepare/confirm writer after the transaction; an interrupted confirmation is retried.
No external providers, network permissions, migrations, or credentials are involved.
The integration test covers a missed day, DST/month rollover, replay, preserved edits
and sessions, untouched empty personas, coverage and the qualified monthly budget.

These credentials are test material, not secrets. Never reuse their passwords
for a real account.

| Scenario | Email | Password | Intended coverage |
| --- | --- | --- | --- |
| Polished demo | `demo+full@nohmi.test` | `#%YxqD2Kz%8S#3` | Every workspace with polished calendar, task, mail, finance, goal, review, activity, and preference data |
| Loaded workspace | `qa+loaded@nohmi.test` | `Testing12345!` | A second broadly populated account for mutation-heavy QA |
| New onboarding | `qa+onboarding-new@nohmi.test` | `Testing12345!` | Unverified, `not_started` account at the welcome step |
| Google onboarding | `qa+onboarding-google@nohmi.test` | `Testing12345!` | Verified, `in_progress` account at Google setup with Calendar and Mail selected |
| Apple onboarding | `qa+onboarding-apple@nohmi.test` | `Testing12345!` | Verified, `in_progress` account at Apple setup with Calendar and Mail selected |
| Finance onboarding | `qa+onboarding-finances@nohmi.test` | `Testing12345!` | Verified, `in_progress` account at Finance setup with Tasks and Finances selected |
| Finances setup | `qa+finance-setup@nohmi.test` | `Testing12345!` | Linked bank with Finances setup not started: checking with two bank vaults (Plaid "cash management", kept out of spending money), inferred pay, four bills to confirm, a transfer pair and three months of spending for the guided iPhone setup |
| Ready onboarding | `qa+onboarding-ready@nohmi.test` | `Testing12345!` | Verified, `in_progress` account at the final Tasks-only summary |
| Empty workspace | `qa+empty@nohmi.test` | `Testing12345!` | Completed setup with no material beyond the local calendar |
| Recovery states | `qa+recovery@nohmi.test` | `Testing12345!` | Populated account with expired Google authorization and a finance account requiring reauthentication |

### Additional Finance users

These users share the QA password listed for the loaded workspace above. Use
`pnpm fixtures:list` for the complete catalog. The original linked setup remains
available, and the empty workspace and five app onboarding users start without
financial accounts or transactions.

| Email | Expected behavior after a fresh load |
| --- | --- |
| `qa+finance-preview@nohmi.test` | Two unreviewed payroll labels, a final old payment and a refund. The estimate waits for the person's decision. |
| `qa+finance-switch@nohmi.test` | Same evidence, processor changed. Northstar is paused, Harbor keeps the original job identity. |
| `qa+finance-job@nohmi.test` | Same evidence, new employer. Northstar is paused, Harbor has a distinct job identity. |
| `qa+finance-concurrent@nohmi.test` | Two current jobs, separate payday choices. |
| `qa+finance-split@nohmi.test` | $3,625 to checking and $500 to savings. Only the checking leg determines the payday horizon. |
| `qa+finance-ledger@nohmi.test` | A paid and an upcoming weekly bill, a split grocery receipt, a partial repayment and a saved period review. |
| `qa+finance-import@nohmi.test` | Edited Venmo note, opposite transfers, one confirmed duplicate pair and specific amount, refund and reimbursement review cases. |
| `qa+finance-currency@nohmi.test` | Separate USD and EUR wallets with a 50-unit purchase in each. No combined spending estimate. |
| `qa+finance-gap@nohmi.test` | Bank history has a missing interval. The connection needs transaction coverage. |
| `qa+finance-reconnect@nohmi.test` | One USD bank connection needs renewed authorization. |

## Data contract

- Users and seeded records use stable UUIDs. Service-created records such as reviews,
  allocations, CSV imports and match events receive fresh IDs on reload. PostgreSQL creates
  each user's Inbox through the user trigger; the loader resolves that generated ID before
  assigning Inbox Tasks and never inserts or mutates Inbox directly.
- Calendar, task, and financial dates are regenerated relative to load time so
  Today, the current week, and the current month stay useful.
- Provider-backed records are projections with no real credentials. They are
  suitable for reading, empty/error/reconnect UI, and service behavior that does
  not call a provider.
- The demo and loaded-workspace accounts cover all-day, overlapping, tentative,
  focus, private, and future calendar events; the protected Task Inbox plus
  Personal, Work, and Shopping Lists; same-named Projects across different Lists;
  same-List Project moves; open, due, reserved, completed, cancelled, and trashed
  Tasks; unread, starred, snoozed, attachment, draft, and rule mail states; and
  cash, investment, debt, budget, review, recurring, alert, pending, and transfer
  finance states.
- Playwright loads this same catalog into its disposable PostgreSQL container
  and verifies the demo login across Calendar, Tasks, Mail, and Finances.

The canonical catalog and loader live in
`apps/api/src/qa-fixtures.ts`. Keep fixture additions deterministic, scoped to
the named users, and free of real provider credentials or personal data.

## Plaid regression and sandbox testing

Plaid regression tests use synthetic provider responses and an isolated PostgreSQL database by
default; they make no Plaid calls and require no real Plaid credentials. This covers account
selection, reconnect, duplicate comparison, resolution, and retry behavior without creating provider
Items or adding test records to production.

An optional real Plaid Sandbox check must use a separate local runtime, its own database, and
Sandbox-only keys with explicit `PLAID_ENV=sandbox`. Never seed or connect test Plaid accounts in
the production runtime or database. The Mac production environment generator rejects configured
Plaid credentials unless both `PLAID_CLIENT_ID` and `PLAID_SECRET` are nonblank and
`PLAID_ENV=production` is explicit; omit both keys to leave Plaid disabled. This deployment check
is specific to the actual production runtime, so isolated local builds may still use Sandbox.
Configuration validation does not prove that provider credentials or live authorization work.

## Alex Morgan's planning story

The polished demo is Alex, a New York operations director at fictional Harbor Arts Center. Alex is opening
an affordable autumn workshop program while protecting time for a neighborhood 10K, friends, family, and a financial
buffer. A photography book is deliberately paused; an apartment reset and banking cleanup are wins
already completed. Motives explain the tradeoffs, including older beliefs Alex has retired.

`apps/api/src/qa-planning-story.ts` supplies this demo-only planning overlay: eight goals, seven
motives, seven projects across the existing Lists, 26 Tasks, and ten Reminders. It includes active,
paused, and completed goals; active/inactive motives; due, overdue, scheduled, unscheduled,
completed, cancelled, and trashed commitments. Work underway uses the real open Task lifecycle
with progress in notes; there is no invented in-progress enum. Dates roll with fixture load time
in America/New_York, and IDs remain stable. Existing calendar/mail/finance data and other personas
keep their existing fixture scenarios. A full fixture load restores the story.

## Candidate story personas (not loaded yet)

The populated demo is a life outside nohmi; product names belong in fixture infrastructure and
login domains, never in the person's employer, goals, or responsibilities. Keep technical
onboarding/empty/recovery accounts separate from these human stories.

- **Alex Morgan — steady community organizer.** Runs an arts center's autumn program, trains
  for a 10K, hosts friends, and builds a cash buffer. This is the currently loaded demo.
- **Sam Rivera — working parent with changing shifts.** Hospital work, school pickups, shared
  household responsibilities, a family trip, and saving for a reliable car. Cover tight days,
  rescheduling, short reminders, and genuinely competing commitments.
- **Priya Shah — independent ceramicist.** Client commissions, a seasonal market, workshop
  teaching, uneven income, invoices, tax reserves, and a creative project on pause. Cover
  project-heavy work, deadlines, correspondence, and money uncertainty.
- **June Park — returning student and caregiver.** Part-time study, a job change, supporting a
  parent, language practice, and moving home. Cover a light or interrupted schedule, long-term
  goals, gradually completed setup, and partial histories.

Before adding another persona, connect their story across goals and motives, task lists and
projects, reminders, calendar, mail, financial records, rituals and past responses. Reviews
should preview a concrete decision grounded in those records. Include completed and cancelled
work, quiet days, interruptions, realistic overdue items, and long or missing optional fields.
Use fictional people/providers and relative dates; do not equate more records with better coverage.

## Finance planning coverage

`demo+full@nohmi.test` has reviewed Finance setup, individual account ownership,
a canonical financial profile, and an approved, balanced $8,250 monthly budget. It covers
housing, groceries, dining, subscriptions, travel, card repayment, emergency savings, a hiking trip,
long-term investing, and a $500 buffer. Wealth includes active, paused, and completed goals,
with explicit progress evidence. Cash flow includes confirmed payroll and bill schedules,
cash-balance statements with protected floors, and explicit transaction reflection evidence.
The payroll calendar deposits $4,125 on the 1st and 15th, for $8,250 per month and
$99,000 annual take-home. The salary field separately stores $145,000 before tax.
Rounded annual labels are display values only. The Dec 12 calendar example starts
with $8,425.34 in checking and $2,800 rent due by Dec 15, leaving $5,625.34.

`qa+loaded@nohmi.test` has unreviewed biweekly income, populated goals, and an incomplete
budget with $500 still to allocate. Use it for incomplete-plan and approval recovery checks.
The empty, onboarding and connector-recovery personas keep their original missing setup,
unknown ownership and missing planning data. No real provider or automation is connected.
Reloading fixtures restores these states and refreshes dates in America/New_York.

Spending offers Bubbles, List, Trends and Rhythm through its View control. These views use
ledger transactions; planning fixtures do not manufacture posted spending or historical balances.

The full demo also has Essentials and Lifestyle budget buckets and a confirmed current-month
USD baseline scoped to checking, savings and the credit card. Spending can compare observed
monthly usage against approved category allocations. Transfer legs retain their incoming/outgoing
evidence. The loaded QA persona intentionally lacks this confirmation. The full demo now carries explicit synthetic account/date coverage through yesterday;
other manual-source history remains uncertified. Coverage is separate from budget confirmation.

The full demo additionally seeds four completed calendar months of posted transactions relative
to the reload date: twice-monthly payroll, rent, weekly groceries, weekday coffee, weekend dining,
subscriptions, and variable travel (including one larger trip). Monthly amounts and weekday
activity vary deterministically for Trends and Rhythm. Current-month payroll includes only deposits through the
owner’s local date. Current balances come from explicit statements.

## Settings collection state previews (development only)

For visual state audits without deleting fixture records or stopping services, append
`dataState=empty` or `dataState=error` to an existing local `/settings?page=…` URL.
The visible Development preview notice names the simulation and provides Exit preview,
which reloads the actual route without the parameter. Use a single audit tab and inspect
1100 × 844 and 390 × 844; scroll lower collections into view before capturing them.

`apps/web/src/features/settings/dev/data-state-preview.tsx` is a loopback-only, development
read adapter for an explicit list of collection endpoints (history, goals/motives,
activity, connections, calendars, sessions, invitations, agent credentials, and Mail
accounts/rules). The API composition root loads it only in browser development, never
in the desktop transport or production configuration. Authentication, configuration,
and permission gates remain real; an inaccessible admin route stays inaccessible.
It returns a successful empty read or a simulated 503, not an access-denial simulation.
The ritual current-state read retains the authoritative response/auth errors and hides
only its overlay in this isolated view; no completion, skip, or snooze is written.
Mail account previews retain other authoritative setup context.

Record mutations on the same origin return 409 while the mode is active, preventing
an absent-record preview from overwriting actual records. Auth flows remain real, and
other origins are never intercepted. Exiting preview clears the simulated query cache
through navigation/reload; re-enter normal mode before testing real mutations. These
previews prove presentation/recovery composition, not provider or production availability.
Use regression tests for actual retry/criteria retention, authority, and cached-data paths.
Preserve curated demo data during presentation-only audits; do not reload the catalog
solely to generate absence. The QA persona remains available for genuine empty-data tests.

### Local owner and native Settings acceptance

The worktree development Compose API defaults `OWNER_EMAILS` to the existing
`qa+loaded@nohmi.test` fixture when no explicit owner list is configured. This is
local QA configuration only; explicit owner configuration wins and production
configuration is unchanged. Use that fixture to exercise Invitations through its
real permission gate. Never promote the polished demo or bypass client/API checks.

For native UI acceptance, run the current worktree frontend through the actual
Tauri bridge in a separately identified QA application pointed at the local
runtime. An installed release with older assets is not evidence for local changes.
The app must launch from a valid macOS bundle with its declared sound resources;
launching the debug executable directly can crash UserNotifications. An unsigned QA
bundle cannot prove signed widget installation, login registration, or release delivery.

Full-demo coverage records certify all four accounts from the start of its four history months
through yesterday in America/New_York. Rhythm shows populated historical days and confirmed zeros;
today stays provisional and future days stay unknown. Reload recreates both records and coverage.

The full demo also includes five recent fictional Finance Activity records: account ownership/planning confirmation, transaction categorization, and emergency-fund progress. Completed owner receipts and matching audits drive the real Activity projection and before/after disclosures. Dates are relative to fixture load; reloads replace the same stable records. The focused Finance users also record the actual service decisions used to build their scenarios. No live agent automation or financial action is executed by these history fixtures.

### Browser recovery acceptance isolation

Unrelated ritual and settings recovery acceptance uses `e2e/recovery-fixtures.ts` to
serve the canonical weather fixture before navigation. Additional browser pages must
install `fixtureWeather` before their first navigation. The dedicated weather recovery
test keeps its explicit failure/retry behavior and does not use this successful fixture.

Register restoration before mutating shared fixture state. The `cleanup` fixture runs
restorers in reverse order during Playwright teardown, with its separate timeout budget,
and reports restoration errors after attempting all registered restorers. Capture an
authenticated standalone API context while the page is available; do not depend on
`page.request` in a timed-out test body's `finally`. Ritual restoration also removes
created optional reminders. `cleanup-recovery.spec.ts` intentionally expires one body
and verifies that the next fresh settings login cannot see its temporary ritual.

The polished demo includes an evening reading/planning block, starting no earlier
than 9 p.m. or 15 minutes after the fixture run, plus workshop, running and money
check-in events in the coming week. These remain fictional local records with stable
IDs and regenerate on reload; late-night runs may put the next block tomorrow.

### Finance institution artwork

Populated personas use fictional balances and transactions at named real institutions: Chase
checking, Discover savings, Wells Fargo brokerage and an American Express credit card. Their
masked numbers are fictional. Existing stable record IDs, account kinds and recovery states remain
unchanged. These are offline provider-shaped projections with unusable credential placeholders and no
scheduled sync; they never connect to the named institutions.

Each account carries an offline PNG in `institutionBranding.logo`, the same response field used
for provider-supplied institution artwork. This exercises API serialization and native/web image
loading without relying on remote logo hosts. Full-color artwork is sourced from institution websites, with source URLs recorded in
`apps/api/src/fixtures/institution-artwork/sources.json`. Native logos use a 44-point frame with
aspect-ratio preservation and no tint. Regenerate it with:

```bash
node scripts/generate-fixture-institution-logos.mjs
```

### Finance conversation preview

The full demo and loaded QA persona include six chronological user/assistant messages about the
$78.25 uncategorized popup purchase. The conversation uses the normal Finance history endpoint
and references the existing fixture transaction. It illustrates categorization and notes without
claiming an applied edit, creating a merchant rule, or dispatching agent work. Empty and recovery
personas retain their own states. Reload fixtures to restore this conversation and review item.
