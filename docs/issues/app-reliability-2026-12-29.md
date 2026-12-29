# nohmi reliability recheck · December 29, 2026

[Specification](../implementation/specs/2026-12-29-app-reliability.md) · [Implementation plan](../implementation/plans/2026-12-29-app-reliability.md)

**The December 29 baseline had 49 outstanding findings out of 61.** 44 reproduced, five reproduced on fewer paths and 12
passed their original checks. These are symptoms. The plan groups them into 16 changes and keeps the 12
passes as regression tests. The numbers and priorities follow the December 26 audit.

| Priority | Open | Partial | Remaining | Passed | Retested |
| --- | ---: | ---: | ---: | ---: | ---: |
| P1 · High impact | 8 | 1 | **9** | 1 | 10 |
| P2 · Workflow | 23 | 2 | **25** | 7 | 32 |
| P3 · Clarity and polish | 13 | 2 | **15** | 4 | 19 |
| Total | 44 | 5 | **49** | 12 | 61 |

The first changes addressed stale deletes and disappearing drafts. A second device lost a newer saved message, and typing
in Search moved part of the query into the recipient field. Other immediate risks include hidden or
misleading amounts, displaced events, wrong deadlines, an editor crash and silent loss of imported text.

## Implementation checks

All 49 findings have implementations and regression tests in the 16 groups below. Each row links to the regression tests for
the IDs in that row. The detailed observations further down describe **the original baseline**.
“Open” and “Partial” there are historical results. They do not describe the working tree.

| Work | Findings | What the tests check |
| --- | --- | --- |
| A · Mail discard | 01 | [Concurrent discard and Undo](../../apps/api/src/mail/service.edges.integration.test.ts), [rejected sends](../../apps/api/src/mail/service.integration.test.ts), [MCP](../../integration/workspace-agent/mail.integration.test.ts) and [conflict choices](../../apps/mobile/src/features/mail/drafts.test.tsx) |
| B · Composer | 02, 04, 48 | [Browser Back and private search](../../e2e/mail-reliability.spec.ts), [new, saved and reply editors](../../apps/mobile/src/features/mail/header-search.web.test.tsx) and [Unread title](../../apps/mobile/src/features/shell/page-title.test.ts) |
| C · Goal writes | 32, 35, 55 | [Lost response and two editors](../../e2e/settings-reliability.spec.ts), [stored versions](../../apps/api/src/routes/goals.integration.test.ts), [Tasks review](../../apps/mobile/src/features/tasks/goals.test.tsx) and [completed goals and retry choices](../../apps/mobile/src/features/goals/settings.test.tsx) |
| D · Transaction meaning | 06, 15, 16, 47 | [Transfer signs and active splits](../../apps/mobile/src/features/finances/transaction-presentation.test.ts), [currency bounds](../../apps/api/src/finance/service.integration.test.ts), [chat labels](../../apps/mobile/src/features/finances/screens.test.tsx) and [record ownership](../../apps/api/src/finance/conversation-service.integration.test.ts) |
| E · Time | 07, 09, 41 | [Clock changes and moves](../../apps/mobile/src/features/calendar/grid.web.test.tsx), [quick entry](../../apps/mobile/src/features/tasks/quick-task.test.ts) and [recurring deadlines](../../apps/api/src/tasks/recurrence.integration.test.ts) |
| F · Input validation | 08, 54 | [Repeat intervals](../../apps/mobile/src/features/tasks/repeat-draft.test.ts), [editing and correction](../../apps/mobile/src/features/tasks/editors.test.tsx) and [required ritual time](../../apps/mobile/src/features/rituals/settings.test.tsx) |
| G · Notes | 10, 28, 52, 53 | [Heading preservation](../../packages/domain/src/notes/notes.test.ts), [pin ordering, duplicate choices and every search term](../../apps/api/src/notes/notes.integration.test.ts) and [editing existing choices](../../apps/mobile/src/features/notes/field-logic.test.ts) |
| H · Ledger layout | 05, 19 | [Ledger columns](../../apps/mobile/src/features/finances/ledger.test.tsx) and [transaction and bill bounds](../../e2e/finance-reliability.spec.ts) |
| I · Financial review | 14, 17, 22, 23 | [Flags and cases](../../apps/api/src/finance/service.integration.test.ts), [question destinations](../../apps/mobile/src/features/finances/screens.test.tsx), [blocked history](../../apps/api/src/finance/glance-service.integration.test.ts) and [period totals](../../packages/client-features/src/finance/spending-coverage.test.ts) |
| J · Ledger queries | 18, 20, 45 | [Paused typing and filters](../../e2e/finance-reliability.spec.ts), [URL round trips](../../apps/mobile/src/features/finances/ledger-url.test.ts) and [multi-year labels](../../apps/mobile/src/features/finances/transaction-presentation.test.ts) |
| K · Task views | 38, 39, 40, 61 | [Deadline order and cursors](../../apps/api/src/tasks/workspace-service.integration.test.ts), [temporary filters](../../apps/mobile/src/features/tasks/browser-workspace.routing.test.tsx), [scope](../../apps/mobile/src/features/tasks/web-route.test.ts) and [project names](../../apps/mobile/src/features/shell/browser-shell.test.tsx) |
| L · Calendar | 11, 12, 13, 43, 44 | [Pinned axes, timeline and return focus](../../e2e/calendar-reliability.spec.ts), [interval budgets](../../apps/mobile/src/features/calendar/lane-label.web.test.ts), [Today eligibility](../../apps/api/src/today/glance-service.test.ts) and [personal events](../../apps/mobile/src/features/calendar/today-view.test.tsx) |
| M · Mail access | 24, 25 | [Mark-read permission versus missing conversation](../../apps/mobile/src/features/mail/open-conversation.test.tsx), [reconnect and sender availability](../../apps/mobile/src/features/mail/drafts.test.tsx) |
| N · Actions | 26, 56 | [Star](../../e2e/mail-reliability.spec.ts), [Profile switches above the dock](../../e2e/settings-reliability.spec.ts) and [form feedback and keyboard](../../apps/mobile/src/components/forms/form-save.test.tsx) |
| O · Capabilities | 34, 42, 50, 51 | [Notifications](../../apps/mobile/src/features/settings/web-page.test.tsx), [location](../../apps/mobile/src/features/briefing/location-support.test.ts), [Memory](../../apps/mobile/src/features/knowledge/share.test.ts) and [global search](../../apps/mobile/src/components/navigation.test.tsx) |
| P · Setup and loading | 36, 59, 60 | [Step progress and focus](../../e2e/expo-account-journeys.spec.ts), [resource names](../../e2e/settings-reliability.spec.ts) and [late verification](../../apps/mobile/src/features/shell/account-setup.test.tsx) |

- [x] Recheck original triggers on main and separate the 12 passing controls.
- [x] Implement all 16 groups and add a regression check for every outstanding finding.
- [x] Run the focused checks together and record the result.
- [x] Add a [Messages regression](../../e2e/messages-reliability.spec.ts) for the WebKit finding from the recheck.
- [ ] Complete full verification on the final commit. The PR checks track that result.

### Verification on December 29

**All 26 applicable Chromium cases passed across the initial run and focused reruns.** The checks below ran on local
fixtures. No external mail, connected bank or production migration was involved.

- The combined browser selection covered desktop and phone Chromium. The initial run had 25 passes,
  one phone failure and two platform-specific skips. The phone check had measured Star before the
  inbox summary was dismissed. The corrected test waits for that transition. The wide ledger case
  runs only on desktop and the short bill case only on phone. Both ran on the intended layout.
- Repeating Mail on the phone also exposed a delayed scroll that blurred the new search field.
  Dispatching a scroll from the message pane moved focus from Search Mail to no field in the
  earlier bundle. With the [shared dismissal rule](../../apps/mobile/src/components/keyboard-dismiss.ts),
  focus stayed on Search Mail, “board” stayed in Search and the draft stayed intact. Both Mail cases
  passed twice on each layout, eight passes on the rebuilt export. The [keyboard tests](../../apps/mobile/src/components/keyboard-scroll-view.test.tsx)
  also check native behavior. The last focused run of keyboard, screen and Mail tests passed 25/25.
  The mobile package typecheck passed again after this change.
- Browser checks included loss of a successful goal response followed by retry, a separate two-session
  edit conflict, an actual JSON download, delayed settings reads, registration and setup, save recovery,
  a live composer and browser history, keyboard focus, pane bounds and hit testing. The dedicated
  browser harness used longer readiness and assertion timeouts on a heavily loaded host.
- The database suites used disposable PostgreSQL 17. The combined browser run also used a temporary
  local PostgreSQL 16 database. Its configuration endpoint could not set PostgreSQL 17's
  `transaction_timeout`. Replayed Finance and Mail on 17.5. Direct and reloaded Financial profile
  addresses reached the heading and form fields at 390 and 1280 px there.
- Focused unit, component and PostgreSQL runs covered the files above. Examples include the
  234-test Mail follow-up, 147 Tasks checks after the missing-hour change, 93 Calendar and goal
  checks, 67 checks across shell, goals and Spending summary, and 20 transfer-formatting checks.
  Runs overlap. Some early broad runs hit timeouts or stale mocks during parallel edits.
  Those groups were checked again separately.
- The 12 controls were replayed. These were draft protection and keyboard navigation (03, 27),
  the Financial profile alias and custom range (21, 46), Notes search (29), Rituals export (30),
  search sizing and fast typing (31, 49), Profile dismissal and invalid times (33, 57), email
  validation (37) and Desktop App navigation (58). All 64 header checks retained the query and focus
  at 320, 360, 375 and 390 px across Chromium and WebKit. Minimum field width was 70 px.
  That run also identified a separate 28 px WebKit overflow on Messages at all four widths.
  The new regression reproduced a 418 px document at 390 px. The shared header now sizes its
  dismissal layer to the window instead of extending 40 px beyond the header’s 12 px inset.
  The test checks document width, layer bounds, query and focus retention, and outside dismissal.
  Both standard Chromium projects exercise it. With Playwright WebKit installed, run
  `PERSONAL_OS_E2E_WEBKIT=1 pnpm exec playwright test --project=mobile-webkit e2e/messages-reliability.spec.ts`.
- The full `pnpm verify` attempt passed repository checks and lint, then stopped on the optional
  bank-direction type in two web callers. Corrected the shared type and added an explicit
  `undefined` regression. Web, mobile and API package typechecks passed independently.
  That initial attempt ended before coverage, the all-package build and unfiltered Playwright.
  Installed iOS and macOS clients, real providers and native sharing still require release validation.

### Follow-up review

- Keep local Mail text available to copy when the saved revision is already sending. A lost
  goal response or an unfinished Finance link must not duplicate a goal or overwrite newer edits.
- Use the same Finance currency and transaction filters in the typed client and agent tools.
  Preserve fractional stored amounts in conversation labels, filters and ledger rows.
- Reject a skipped local minute before binding an automation. A rejected live date filter reverts
  on blur so the displayed filter tracks the active query, including after Reset.

### Deployment notes

- Apply [0299](../../packages/database/migrations/0299_task_deadline_intent.sql) and
  [0300](../../packages/database/migrations/0300_task_deadline_view.sql) in order before deploying
  task readers and writers. Older series keep their known schedule until the owner confirms a deadline.
  Keep the existing mixed date order for saved views. The new deadline order is separate.
  After a deadline preference is saved, older readers reject it. Prefer a compatible forward
  repair and preserve preferences, revision checks and migration history.
- Release the typed client, API and MCP changes together. Mail draft discard and goal updates and
  deletion require the reviewed `expectedUpdatedAt`. A missing version fails validation. A conflict
  preserves the current data. Refresh older clients before retrying. Older Undo records without a provable revision leave the draft alone.
- Goal creation and disjoint edits reuse owner-scoped audit snapshots in the write transaction.
  This avoids duplicating goal content in a second receipt store. The deleted-ID check uses the
  deletion event. Its protection lasts as long as those events are retained. Before changing retention,
  keep a durable content-free tombstone for any ID that may still be replayed.
- CSV transfer amounts now follow the movement direction. An unknown direction leaves the signed
  amount blank and adds an **Unsigned amount** column. A filtered export can also include
  **Unsigned matching category amount**. Imports should use header names. Older amount-filter links
  without a currency keep their all-currency meaning and display it explicitly.

## How to read the baseline results

The baseline was `f765532a0`. The retest used `origin/main` at `3771c5ec67e4594d6c44fdeedcf40af17cfbbd28`,
a local Expo web release, the local API and isolated PostgreSQL fixtures. We used Chromium desktop and
phone layouts, WebKit for the header search matrix and direct API or logic checks where indicated.
The transfer CSV check exercised the real formatter. Weather used a fixture. No installed iOS or macOS
build, real provider sign-in, live delivery, bank connection or device notification was verified.

**Open** means the original failure still occurs. **Partial** identifies both the path that improved and
the remaining failure. **Passed** applies only to the trigger we tried. Each row links to a starting
point in the tested source and to the plan section that owns the outcome. A plan letter can cover more
than one surface. The evidence report contains original triggers, current methods and captures.

Both earlier test failures passed on both viewport projects. The same was true for the page overflow
test, for **six focused passes** in total. The full suite was outside this targeted rerun.

- [Finance recovery](../../e2e/finance-setup-modes.spec.ts#L474) preserved the form through transport failure.
- [Settings recovery](../../e2e/workspaces.spec.ts#L220) passed. A separate replay waited for navigation
  after Save. Reload landed on Today and reopening Settings showed the saved value at both sizes.
  Wait for the intended route and verify persistence after reopening to remove a timing dependency.
- [Page width](../../e2e/workspaces.spec.ts#L78) passed even when row amounts were outside their container.
  Verify text bounds and hit targets inside components as well as document width.

## P1 · High impact · 9 remaining

### 01 · Mail · Discarding an older draft deletes another device’s newer edits

**Open** · Two Chromium sessions and API · [drafts.ts](../../apps/mobile/src/features/mail/drafts.ts#L381) · [Plan A](../implementation/plans/2026-12-29-app-reliability.md#a-draft-deletion)

The phone saved a changed reservation. The desktop still showed “Remember binoculars”. Confirming discard returned 204 and removed the newer phone draft. A stale PATCH correctly returned 409.

<details>
<summary>Original trigger, cause and regression check</summary>

Open a saved draft on desktop and phone. Change the message on the phone, save it and wait for confirmation. Leave the original desktop editor open, then discard from that editor. Reload Drafts on the phone.

**Why** · Delete only takes the ID. It omits the expectedUpdatedAt check already used for updates.

**Check** · Race an update against a stale discard in two sessions. Return conflict and retain newer text. Deleting the reviewed version still succeeds.

</details>

### 02 · Mail · Browser history still loses unsaved mail

**Partial** · Chromium at 1440 × 900 · [leave-page.ts](../../apps/mobile/src/features/shell/leave-page.ts#L10) · [Plan B](../implementation/plans/2026-12-29-app-reliability.md#b-composer-and-history)

Back followed by Forward reopened an empty composer without a prompt. Drafts and Notes links now asked to discard, and cancelling preserved text.

<details>
<summary>Original trigger, cause and regression check</summary>

Start a new message, fill the subject and body, press browser Back, then Forward. Repeat by clicking Drafts in the sidebar or switching to Notes from the workspace rail, then return with Back.

**Why** · Shell links call leavePage. History traversal within the same document bypasses the beforeunload listener.

**Check** · Exercise Back, Forward, sidebar, rail, tab close and reload for a new message and a reply with unsaved text. Confirmed exits happen once and cancellation keeps the text.

</details>

### 04 · Mail · Searching Mail erases the open message and sends keystrokes to To

**Open** · Chromium at 1440 × 900 · [header-search.web.ts](../../apps/mobile/src/features/mail/header-search.web.ts#L24) · [Plan B](../implementation/plans/2026-12-29-app-reliability.md#b-composer-and-history)

Typing “board” at 100 ms per key cleared To, Subject and Message. Only “b” stayed in Search Mail. The remaining “oard” appeared in To.

<details>
<summary>Original trigger, cause and regression check</summary>

Start a new message. Enter a recipient, subject and body. Without saving, open Search Mail and type “board” at a normal pace.

**Why** · Header search checks leaveConversation only when a thread exists. A new message has no thread and the URL transition resets its state and refocuses To.

**Check** · Typing or pasting into search retains the recipient, subject, body and selection. No characters enter To. Include both new and reply flows.

</details>

### 05 · Finances · The ledger hides amounts at intermediate widths

**Open** · Chromium at eight widths, screenshot and first row bounds · [ledger.tsx](../../apps/mobile/src/features/finances/ledger.tsx#L32) · [Plan H](../implementation/plans/2026-12-29-app-reliability.md#h-visible-amounts)

At 768 and 1100 px the amount spans x=780–876 but its row ends at 732 and 724 respectively. At 1200 it is clipped. At 1280 it fits.

<details>
<summary>Original trigger, cause and regression check</summary>

Open Transactions and narrow the browser to 768 px, then widen it to 1100 and 1200 px with the default chat panel open. Compare with 1280 px.

**Why** · Window width selects the table even when navigation and chat leave less than the 544 px required by its columns.

**Check** · At 768, 820, 900, 1024, 1100, 1160, 1200 and 1280 px with chat open and closed, verify every amount fits the visible row and remains legible. Document overflow alone missed it.

</details>

### 06 · Finances · Opposite transfers both export as positive

**Open** · Chromium list and detail, API and actual transactionsCsv helper · [ledger.tsx](../../apps/mobile/src/features/finances/ledger.tsx#L52) · [Plan D](../implementation/plans/2026-12-29-app-reliability.md#d-transaction-meaning)

Both $20 Bank transfers look positive. Their provider directions are expense and income. The generated CSV sums to +$40 instead of zero. Native file sharing was outside this check.

<details>
<summary>Original trigger, cause and regression check</summary>

Filter Transactions to Transfers. Open each Bank row. Compare their source directions and the output of the iPhone transactionsCsv function.

**Why** · The transfer classification replaces the direction used for formatting and CSV signing even when account movement is known.

**Check** · Paired transfers show out and in, export −20.00 and 20.00, sum to zero and stay outside spending. Test debt, missing direction, normal income and expense.

</details>

### 07 · Calendar · A 15-minute event move changes direction or distance at clock changes

**Open** · Chromium keyboard move, API response and reload · [grid-logic.ts](../../apps/mobile/src/features/calendar/grid-logic.ts#L130) · [Plan E](../implementation/plans/2026-12-29-app-reliability.md#e-time-and-recurrence)

On New York’s 2027 clock changes, one 15-minute upward step moves a 03:00 meeting forward 45 minutes in March and a 02:00 meeting back 75 minutes in November. Both changes persisted after reload. The autumn hour then reads 01:45–01:45.

<details>
<summary>Original trigger, cause and regression check</summary>

Create a one-hour event at 3 a.m. on March 14, 2027 in New York. Focus the event and press Alt+Up once. Reload. Repeat at 2 a.m. on November 7.

**Why** · The grid converts a wall minute to one instant even if that minute is missing or repeated. Resize and the full editor already have stronger checks.

**Check** · Replay Alt+Up and drag on both dates in New York. Require review before writing when no unique target exists. On an ordinary day assert a 15-minute move, preserved duration and successful undo after refresh.

</details>

### 08 · Tasks · Typing an out-of-range repeat interval crashes the task editor

**Open** · Chromium editor and direct rule replay · [repeat-draft.ts](../../apps/mobile/src/features/tasks/repeat-draft.ts#L81) · [Plan F](../implementation/plans/2026-12-29-app-reliability.md#f-editable-validation)

For a saved Mon/Wed/Fri rule, 366 succeeds but 367 throws ZodError even though the range check detects it. The editor disappears before Save and offers Reload or Open Today.

<details>
<summary>Original trigger, cause and regression check</summary>

Create a weekly recurrence for Monday, Wednesday and Friday. In the task editor, enter 367 in Repeat every. Compare 366.

**Why** · The custom rule calls parse during render before the save guard runs. Presets use safeParse.

**Check** · Exercise custom and preset rules with empty, 0, 1, 366, 367 and decimal input. Invalid drafts stay mounted, do not write, and can be corrected without losing weekdays.

</details>

### 09 · Tasks · A work date overrides an explicit deadline in quick entry

**Open** · Task quick-entry parser replay · [quick-task.ts](../../apps/mobile/src/features/tasks/quick-task.ts#L64) · [Plan E](../implementation/plans/2026-12-29-app-reliability.md#e-time-and-recurrence)

At 10 a.m. on Dec 26, “Pay invoice today due tomorrow at 9am” produces a Dec 26 deadline. Removing “today” or the time restores the Dec 27 deadline.

<details>
<summary>Original trigger, cause and regression check</summary>

At 10 a.m. on Dec 26, type “Pay invoice today due tomorrow at 9am”. Remove “today” and compare.

**Why** · The clock resolver prioritizes workDay before the date extracted from an explicit deadline.

**Check** · With a fixed New York clock, assert today’s work date, tomorrow’s 09:00 deadline, retained title and correct behavior for a bare clock or an ignored date chip.

</details>

### 10 · Notes · Importing a long first heading silently loses its ending

**Open** · Local API · [markdown.ts](../../packages/domain/src/notes/markdown.ts#L418) · [Plan G](../implementation/plans/2026-12-29-app-reliability.md#g-notes-integrity)

Both Markdown and HTML imports accepted a 345-character heading but kept only 300 characters and the Bring lunch paragraph. The final decision disappeared.

<details>
<summary>Original trigger, cause and regression check</summary>

Import a Markdown document starting with a 345-character level-one heading ending in “cancel the project if it rains”, followed by “Bring lunch.” Leave the page title unset. Open the saved page and repeat with an HTML h1.

**Why** · takeTitle removes the whole heading after slicing its text to the title limit.

**Check** · Read and re-export headings at 299, 300, 301 and 345 characters in both formats. Preserve all content, including inline markup and multibyte characters.

</details>

## P2 · Workflow · 25 remaining

### 11 · Calendar · Week loses hour labels and Month loses weekdays while scrolling

**Open** · Chromium grid measurements · [week-grid.web.tsx](../../apps/mobile/src/features/calendar/week-grid.web.tsx#L331) · [Plan L](../implementation/plans/2026-12-29-app-reliability.md#l-calendar-layout-and-context)

At 390 × 844, Week’s hour column moves to x = −354 after horizontal scrolling. In Month all weekday labels move to y = −33 after scrolling down.

<details>
<summary>Original trigger, cause and regression check</summary>

With no comparison zone, scroll Week horizontally to Saturday. Then open Month and scroll to the last row.

**Why** · The hour rail is sticky only in comparison mode. Month’s weekday row participates in the vertical scroll.

**Check** · Check all edges at phone and desktop widths, both week starts, hidden weekends, and comparison on and off. Labels remain aligned and in view at maximum scroll.

</details>

### 12 · Calendar · The Week toolbar pushes the timeline off a short screen

**Open** · Chromium grid measurements · [week-grid.web.tsx](../../apps/mobile/src/features/calendar/week-grid.web.tsx#L331) · [Plan L](../implementation/plans/2026-12-29-app-reliability.md#l-calendar-layout-and-context)

At 844 × 390 only about 25 px of timeline are visible. Adding a comparison zone leaves zero and the document becomes 658 px tall. At 320 × 568 the period arrows split across rows and Month extends beyond the screen.

<details>
<summary>Original trigger, cause and regression check</summary>

Open Week with a short viewport. Add a comparison zone, then scroll on the toolbar to reach the grid.

**Why** · A wrapping toolbar, comparison controls and a 360 px minimum scroller compete for the fixed shell height.

**Check** · At 844 × 390 and 320 × 568 with a year-crossing week, show at least one complete hour plus the adjacent labels. No document scrolling or offscreen controls, with comparison both on and off.

</details>

### 13 · Calendar · Closing an event loses both the selected day and time in Week

**Open** · Chromium navigation and scroll measurements · [calendar.web.tsx](../../apps/mobile/src/app/(workspaces)/calendar.web.tsx#L53) · [Plan L](../implementation/plans/2026-12-29-app-reliability.md#l-calendar-layout-and-context)

At 390 × 844, opening River loop with Priya from the far side of Week and returning reset the scroll from (370, 698) to (0, 384). Focus fell to the document body. Dinner with Maya also lost the time.

<details>
<summary>Original trigger, cause and regression check</summary>

Scroll right to Saturday and down to 6 p.m. Open Dinner with Maya, then select Close event. Repeat with the Roadmap check-in under +4.

**Why** · Event detail replaces the grid component and its in-memory scroll state. Remount applies the ordinary initial 08:00 position.

**Check** · Test Back to Calendar, browser Back and closing from the overflow list. Restore the same event and hour, and choose a predictable nearby target if the event was removed. Opening another week must not reuse the old position.

</details>

### 14 · Finances · Needs review omits transactions with open questions

**Open** · Browser and API, before and after scheduled enrichment · [backfills.ts](../../apps/api/src/finance/service/backfills.ts#L380) · [Plan I](../implementation/plans/2026-12-29-app-reliability.md#i-review-and-coverage)

Six flagged transactions persist. Open cases grew from three to eleven after enrichment. Both Bike Shop records have open questions and neither appears under Needs review. Counts are intentionally distinct. The gap concerns which records a person can find.

<details>
<summary>Original trigger, cause and regression check</summary>

Compare Assistant → For you with the Needs review filter on Transactions. Look for both Bike Shop records on the import fixture. Repeat on the ledger fixture for Pet care.

**Why** · The filter and its inverse only read the persisted flag. Enrichment can open questions independently without flagging the transaction.

**Check** · Check transaction identities before and after upkeep, pagination, resolving one of multiple reasons and final closure. Both Bike Shop purchases must be discoverable and held flags retained. Never assert equality of case and flag counts.

</details>

### 15 · Finances · A fully assigned grocery split loses its category label

**Open** · Browser, filtered API and actual CSV helper · [ledger.tsx](../../apps/mobile/src/features/finances/ledger.tsx#L321) · [Plan D](../implementation/plans/2026-12-29-app-reliability.md#d-transaction-meaning)

Groceries finds Neighborhood Market ($125.60 split into $65.60 personal and $60 reimbursable, both Groceries). Uncategorized excludes it. Its row says Uncategorized and the CSV category is blank.

<details>
<summary>Original trigger, cause and regression check</summary>

Filter transactions to Groceries and compare Neighborhood Market with the Uncategorized filter. Run the ledger label and CSV helpers on the returned record.

**Why** · Presentation uses only the parent category, deliberately null for splits. The filter uses allocation evidence.

**Check** · Test complete same-category and mixed splits, partial and empty allocations in full and filtered lists and CSV. The Groceries split retains its category regardless of reimbursement treatment.

</details>

### 16 · Finances · Dollar amount bounds also match euro purchases

**Open** · Browser at 390 and 1280 px and filtered API · [transaction-filters.tsx](../../apps/mobile/src/features/finances/transaction-filters.tsx#L109) · [Plan D](../implementation/plans/2026-12-29-app-reliability.md#d-transaction-meaning)

The $50.00 to $50.00 chip returns both USD 50 and EUR 50 Bookshop purchases.

<details>
<summary>Original trigger, cause and regression check</summary>

Open the transaction URL with minAmount=50 and maxAmount=50 on the two-currency fixture.

**Why** · The UI implies dollars while the query compares only absolute amount without a currency.

**Check** · Verify USD-only and EUR-only exact and one-sided bounds, unknown units, reload and clearing. The chip must describe the actual query.

</details>

### 17 · Finances · Different review reasons look like duplicate category questions

**Open** · Browser For you and review API after enrichment · [assistant.tsx](../../apps/mobile/src/features/finances/assistant.tsx#L110) · [Plan I](../implementation/plans/2026-12-29-app-reliability.md#i-review-and-coverage)

All eleven buttons ask for a category. Bookshop refund, Grocery Delivery amount change and Rail Ticket reimbursement each look identical to their separate unknown-merchant case.

<details>
<summary>Original trigger, cause and regression check</summary>

Open Assistant → For you. Compare the two Bookshop prompts, the two Grocery Delivery prompts and the two Rail Ticket prompts with their open review reasons.

**Why** · The card falls back to a category request for every case lacking a category or suggestion. Separate reasons per transaction are valid.

**Check** · On each of the three transactions confirm each reason has specific copy and opens its own case. Resolving one leaves the other available.

</details>

### 18 · Finances · The amount filter closes after the first digit

**Open** · Chromium paused typing, route and DOM identity probes · [ledger.tsx](../../apps/mobile/src/features/finances/ledger.tsx#L85) · [Plan J](../implementation/plans/2026-12-29-app-reliability.md#j-ledger-queries)

After typing 5 and pausing, the filter closes. The second digit never arrives. Only 5 reaches the URL for the phone minimum or desktop maximum. Both field and Filters button unmount.

<details>
<summary>Original trigger, cause and regression check</summary>

Open Filters. In At least on a phone or At most on desktop, type 5, pause briefly and type 0.

**Why** · Publishing each edit through route replacement remounts the page, losing its local sheet and draft state. Search has the same fault.

**Check** · Type 5 then 0 around a 1.25 s pause into both bounds on phone and desktop. Keep focus and sheet until dismissal. Confirm decimals, clear, reload and history.

</details>

### 19 · Finances · Bill details, amounts and actions overlap on phones

**Open** · Chromium 390×844 detailed subscriptions view, row geometry and screenshot · [recurring-cost-ladder.tsx](../../apps/web/src/features/finances/recurring-cost-ladder.tsx#L241) · [Plan H](../implementation/plans/2026-12-29-app-reliability.md#h-visible-amounts)

Apartment rent source details shrink to 15 px. The amount and Edit statement action crowd the label and overlap other content.

<details>
<summary>Original trigger, cause and regression check</summary>

Scroll below Estimated monthly costs to the active Apartment rent and Electricity records.

**Why** · The detailed renderer reserves trailing actions and price side by side while the first column absorbs the remaining width.

**Check** · Check 320–430 px, long labels, expanded details, larger text and desktop. Ensure text stays readable and hit targets do not overlap.

</details>

### 20 · Finances · Transaction search drops keystrokes after a pause

**Open** · Chromium paused typing, original field identity and paste control · [ledger.tsx](../../apps/mobile/src/features/finances/ledger.tsx#L85) · [Plan J](../implementation/plans/2026-12-29-app-reliability.md#j-ledger-queries)

Type “unk”, wait 1.25 seconds, then type “nown”. Focus moves to the document body and search stays at “unk”. Pasting “unknown” in one edit works.

<details>
<summary>Original trigger, cause and regression check</summary>

Open Search, type “unk”, wait one second and continue typing “nown” without tapping the field again.

**Why** · The debounced search publishes via route replacement. Even the original Filters button is detached.

**Check** · Verify paused typing past debounce, paste, caret edits, clearing, detail and Back. Search value, URL and results converge without refocus.

</details>

### 22 · Finances · Missing bank history is presented as no spending

**Open** · Browser Spending and blocked history fixture API · [spending.tsx](../../apps/mobile/src/features/finances/spending.tsx#L982) · [Plan I](../implementation/plans/2026-12-29-app-reliability.md#i-review-and-coverage)

The week Dec 27–Jan 2 overlaps missing bank history. It shows $0.00 and No spending in this period alongside Unknown coverage · Unavailable.

<details>
<summary>Original trigger, cause and regression check</summary>

Open Spending on the account with five missing statement days. Compare the total and empty state with the account status.

**Why** · Summary and empty list assert zero based on returned rows independently of interval coverage.

**Check** · Complete empty periods alone show definitive zero. Test partial, unknown, future and recovered periods, including a gap straddling week boundaries.

</details>

### 23 · Finances · A blocked bank history gap is described as still syncing

**Open** · Local synchronization, diagnostics, forecast and glance API reads · [glance.ts](../../packages/domain/src/finance/glance.ts#L304) · [Plan I](../implementation/plans/2026-12-29-app-reliability.md#i-review-and-coverage)

River Bank is blocked Dec 24–28 with no retry. Glance reports syncing, diagnostics says healthy and No action needed, while forecast reports stale_source.

<details>
<summary>Original trigger, cause and regression check</summary>

Compare the River Bank account’s synchronization details with Glance and the connection diagnostic.

**Why** · Glance generalizes incomplete coverage to ongoing work. Connection diagnostics omit the account-level history block.

**Check** · Test a healthy connection with one blocked sibling account, active retry, stale and repaired states. Only actual in-progress work can say syncing. A blocked account exposes statement dates and recovery.

</details>

### 24 · Mail · A failed mark-read action says the conversation disappeared

**Open** · Chromium and local API · [reader.tsx](../../apps/mobile/src/features/mail/reader.tsx#L278) · [Plan M](../implementation/plans/2026-12-29-app-reliability.md#m-mail-availability)

Reading Board packet for Friday and its messages returned 200. The automatic mark-read PATCH returned 404. The open reader still showed This conversation is no longer available.

<details>
<summary>Original trigger, cause and regression check</summary>

Open the starred, unread Board packet for Friday. Wait for the automatic mark-read request, then reopen the same thread.

**Why** · The automatic read action runs against unavailable provider capability and treats a 404 from any write as a missing conversation.

**Check** · Replay a 200 read plus unavailable mark-read and a genuinely deleted thread. The unavailable write never reports a deleted conversation.

</details>

### 25 · Mail · A disconnected inbox looks current and offers no repair action

**Open** · Chromium and local API · [browser-workspace.web.tsx](../../apps/mobile/src/features/mail/browser-workspace.web.tsx#L81) · [Plan M](../implementation/plans/2026-12-29-app-reliability.md#m-mail-availability)

The recovery fixture reports stale history and reconnect for read and send. Mail showed no repair action. The account picker gave only its Google needs attention label. New message used that account.

<details>
<summary>Original trigger, cause and regression check</summary>

Open Mail with a fixture whose Google authorization has expired. Check the inbox, open the account menu, then start a new message.

**Why** · A connected row can exist while individual capabilities are blocked. The inbox and sender check existence without presenting the action the provider needs.

**Check** · A disconnected account offers Reconnect and discloses stale data. Local drafts still work. A healthy account has no warning.

</details>

### 26 · Mail · Compose still intercepts Star after scrolling

**Partial** · Chromium at 375 × 667 · [browser-workspace.web.tsx](../../apps/mobile/src/features/mail/browser-workspace.web.tsx#L257) · [Plan N](../implementation/plans/2026-12-29-app-reliability.md#n-action-placement)

The last row now starts below the fold. After dismissing the summary and scrolling 147 px, the star glyph at x=309, y=557 hit New message. Tapping x=305 opened Compose. The left side of the touch area at x=297 hit Star.

<details>
<summary>Original trigger, cause and regression check</summary>

Open Inbox with the four seeded conversations. Tap the center of the star in the last row, Action needed: travel approval, at (309, 601).

**Why** · The page changed the original row position, but the floating compose button still intercepts the trailing row controls at intermediate scroll positions.

**Check** · Hit-test the glyph and full touch region while scrolling at short and regular phone sizes. A star tap never opens Compose.

</details>

### 28 · Notes · Older pins vanish from Recent and the sidebar

**Open** · Chromium and local API · [service.ts](../../apps/api/src/notes/service.ts#L334) · [Plan G](../implementation/plans/2026-12-29-app-reliability.md#g-notes-integrity)

After 100 newer pages the initial Recent response contained zero pins. Show more restored Planting calendar at the top, but it was still absent from the sidebar.

<details>
<summary>Original trigger, cause and regression check</summary>

Pin a page called Planting calendar. Create a Reading log collection and add 100 newer pages to it. Reopen Recent, scroll down to Show more, then return to the top.

**Why** · The server paginates by update time before both clients group the pins present in their local slices.

**Check** · Pin an old page and add 100 newer children. It appears in both initial lists and remains unique after paging, searching and unpinning.

</details>

### 32 · Settings · Retrying a goal after a lost response creates a second copy

**Open** · Chromium + API · [settings.tsx](../../apps/mobile/src/features/goals/settings.tsx#L218) · [Plan C](../implementation/plans/2026-12-29-app-reliability.md#c-goal-writes)

Dropped only the successful create response. Save again returned another 201. Two “Swim before work” records survived reload.

<details>
<summary>Original trigger, cause and regression check</summary>

Add “Swim before work”. Let the first POST to /v1/goals reach the server and then drop only its successful response. Select Save changes again as prompted. Reload Goals.

**Why** · The editor omits the stable goal ID supported by the server. The existing retry check compares only the title.

**Check** · Lose a response, retry twice, then reload. Expect one row and one creation audit event. Reject a different payload under the same ID.

</details>

### 34 · Settings · Settings → Notifications still opens a Mac installer on a phone

**Partial** · Chromium · [phone-home.tsx](../../apps/mobile/src/features/settings/phone-home.tsx#L250) · [Plan O](../implementation/plans/2026-12-29-app-reliability.md#o-page-and-host-capabilities)

The four workspace settings pages no longer offer the misleading link in a phone browser. Settings → Notifications still opens a Mac installer at 390 px.

<details>
<summary>Original trigger, cause and regression check</summary>

In a phone browser, choose Notifications in the Settings list. Then open each of the four workspace settings pages and choose its notifications action under Related settings.

**Why** · The small-screen index still advertises a desktop-only destination and the host redirects it to Downloads.

**Check** · Check the Settings index, Mail, Tasks, Finances and Calendar in browser and installed hosts. No notifications control may open an installer.

</details>

### 35 · Settings · An older goal editor can overwrite a newer description without warning

**Open** · Chromium + API · [settings.tsx](../../apps/mobile/src/features/goals/settings.tsx#L201) · [Plan C](../implementation/plans/2026-12-29-app-reliability.md#c-goal-writes)

A phone saved Saturday plans and 45% progress. An older desktop edit silently replaced the description with Sunday plans. Both saves returned 200. Progress stayed at 45%.

<details>
<summary>Original trigger, cause and regression check</summary>

Open “Hike every month” in two sessions. Edit its description on desktop without saving. On the phone enter a different description, set progress to 45% and save. Save the desktop draft and reopen on the phone.

**Why** · Changed-field patches preserve unrelated data but lack a precondition for the same field.

**Check** · Two sessions edit the same field. Reject the stale save, retain both texts and allow an explicit resolution. Preserve nonconflicting progress.

</details>

### 36 · Setup · Setup changes step without announcing progress or moving focus

**Open** · Chromium · [account-setup.tsx](../../apps/mobile/src/features/shell/account-setup.tsx#L417) · [Plan P](../implementation/plans/2026-12-29-app-reliability.md#p-progress-and-loading)

Back then Continue changed the bar from 67% to 100%. Neither step exposed a current value. Focus stayed on the document body.

<details>
<summary>Original trigger, cause and regression check</summary>

From the ready step, select Back to return to workspace choice. Select Continue. Inspect the active element and accessible progress value after each change.

**Why** · The painted fill uses current and total without exposing them to assistive technology or managing step focus.

**Check** · Navigate both ways by keyboard. Check the new heading receives focus once and announces the correct progress.

</details>

### 38 · Tasks · Due date ordering mixes deadlines and reservations

**Open** · Chromium and local API · [workspace-service.ts](../../apps/api/src/tasks/workspace-service.ts#L162) · [Plan K](../implementation/plans/2026-12-29-app-reliability.md#k-task-queries)

The reserved-only Jan 2 row sorts first. The Jan 8 deadline lands under Jan 3 before the Jan 4 deadline. Both controls still read Due date.

<details>
<summary>Original trigger, cause and regression check</summary>

Reserve one task for Jan 2 without a deadline. Reserve a second for Jan 3 with a Jan 8 deadline. Give a third only a Jan 4 deadline. Choose Due date for sorting and grouping.

**Why** · One relevantAt value mixes deadlines and reservations. The date sort and grouping reuse it, and existing tests require reserved-only records in date order.

**Check** · With the three baseline rows, explicit Due date orders Jan 4 then Jan 8 then No deadline across page boundaries. Verify the default Today tiers, reservation sort and existing saved date views independently.

</details>

### 39 · Tasks · The When filter ignores Today and After today

**Open** · Chromium and URL callback replay · [view-options.ts](../../apps/mobile/src/features/tasks/view-options.ts#L32) · [Plan K](../implementation/plans/2026-12-29-app-reliability.md#k-task-queries)

Any date, Today & overdue and After today all emit /tasks?view=all. The High priority control changes the URL.

<details>
<summary>Original trigger, cause and regression check</summary>

From All tasks & reminders, open the three dots, choose Filters and select After today under When.

**Why** · When emits view, but the URL writer skips view because it also identifies the base workspace scope.

**Check** · From All, apply each When choice, reload and compare rows, selected value and URL. Reset must restore All with prior search intact.

</details>

### 40 · Tasks · Reset filters cannot clear a list chosen in Filters

**Open** · Chromium and URL callback replay · [browser-workspace.web.tsx](../../apps/mobile/src/features/tasks/browser-workspace.web.tsx#L105) · [Plan K](../implementation/plans/2026-12-29-app-reliability.md#k-task-queries)

Picking Work writes a permanent list scope. The editable filters become empty and Reset keeps the list ID.

<details>
<summary>Original trigger, cause and regression check</summary>

From All, choose Work under Filters → List. Reopen Filters and select Reset filters.

**Why** · The writer promotes temporary List and Project selections to navigation scope. Reset never deletes those scope parameters.

**Check** · Apply Work and a project from All, remove each chip and reset after a reload. Verify All returns while entering Work from the sidebar keeps Work on reset.

</details>

### 41 · Tasks · A daily deadline stays an hour late after the spring clock change

**Open** · Local API recurrence and completion · [service.ts](../../apps/api/src/tasks/service.ts#L806) · [Plan E](../implementation/plans/2026-12-29-app-reliability.md#e-time-and-recurrence)

Completing four daily occurrences in New York gives 02:30 on March 13 and 03:30 on March 14, 15 and 16. The 09:30 control stays stable.

<details>
<summary>Original trigger, cause and regression check</summary>

Create a daily task due Mar 13, 2027 at 2:30 a.m. Complete each occurrence and inspect the next three. Repeat with 9:30 a.m.

**Why** · Each next deadline copies the local minute from the previous resolved instant. The spring exception becomes the permanent series time.

**Check** · For a 02:30 daily series, accept the documented gap fallback once, then require 02:30 again on March 15 and 16. Cover skip, completion, explicit edits, date-only deadlines and no deadline.

</details>

### 42 · Today · Use local weather is blocked by the app’s own permissions policy

**Open** · Chromium + mocked weather · [nginx.conf](../../deploy/nginx.conf#L79) · [Plan O](../implementation/plans/2026-12-29-app-reliability.md#o-page-and-host-capabilities)

Even with location permission and mock coordinates, the document blocked geolocation. The weather reads sent no coordinates and the saved city remained.

<details>
<summary>Original trigger, cause and regression check</summary>

Grant geolocation in an isolated Chromium context with mock coordinates. Serve the exported site with its normal headers. Use a saved-city weather fixture and tap Use local weather.

**Why** · The feature offers an action forbidden by the deployment policy. A release test asserts that denial.

**Check** · Assert blocked, unavailable, denied and granted paths. Only an explicit request on a permitted host can use coordinates.

</details>

## P3 · Clarity and polish · 15 remaining

### 43 · Calendar · Narrow Week cards still truncate times

**Partial** · Chromium event card measurements and screenshots · [week-grid.web.tsx](../../apps/mobile/src/features/calendar/week-grid.web.tsx#L576) · [Plan L](../implementation/plans/2026-12-29-app-reliability.md#l-calendar-layout-and-context)

The vertical clipping is fixed. Design critique now uses 46 of 46 px and Read and plan tomorrow uses 22 of 22 px. Narrow lanes still show incomplete times such as “10:30…” or “9:00 AM – 1…”.

<details>
<summary>Original trigger, cause and regression check</summary>

Scroll horizontally to Saturday at 10:30 a.m., then vertically to 9 p.m. Read the event labels.

**Why** · The new title clamp respects the available height. Time display still tests only the height and truncates the range horizontally.

**Check** · Check 22 and 46 px cards and narrow overlapping lanes. Require whole visible lines with no partial time tokens and an intact accessible title and interval.

</details>

### 44 · Calendar · Today and Calendar use different meanings of next

**Open** · Chromium and local API · [glance-service.ts](../../apps/api/src/today/glance-service.ts#L263) · [Plan L](../implementation/plans/2026-12-29-app-reliability.md#l-calendar-layout-and-context)

At 09:58 in New York, Today chooses Design critique at 10:30. Calendar chooses Roadmap check-in at 10:35 and places the earlier shared meeting under “Later”.

<details>
<summary>Original trigger, cause and regression check</summary>

Before 9 a.m. New York time, use the demo with both personal and shared calendars. Read the Today headline, then open Calendar’s Next view.

**Why** · Today considers every visible upcoming timed event. Calendar Next filters for owned, busy events and can look into tomorrow.

**Check** · Test a shared event before a personal one, transparent and cancelled events, a shared-only day and an overnight boundary. Compare both headings and their event lists without scrolling for a scope explanation.

</details>

### 45 · Finances · A thirteen-month filter looks like a single month

**Open** · Browser range comparison and current date helpers · [ledger.tsx](../../apps/mobile/src/features/finances/ledger.tsx#L55) · [Plan J](../implementation/plans/2026-12-29-app-reliability.md#j-ledger-queries)

Dec 1 2025 through Dec 31 2026 has the same Dec 1 to Dec 31 label as December 2026 alone.

<details>
<summary>Original trigger, cause and regression check</summary>

Compare the filter labels produced for Dec 2025 through Dec 2026 and Dec 2026 alone.

**Why** · Each endpoint is formatted in isolation without a year.

**Check** · Compare a thirteen-month and one-month selection, off-year and open bounds, and timezone extremes. No range endpoints should shift days.

</details>

### 47 · Finances · Chat gives two linked transfers the same button name

**Open** · Chromium chat at 390 and 1280 px with accessibility tree · [conversation.tsx](../../apps/mobile/src/features/finances/conversation.tsx#L18) · [Plan D](../implementation/plans/2026-12-29-app-reliability.md#d-transaction-meaning)

After Review grouped decisions, the $375 out of checking and $375 into savings are both labeled Attached transaction.

<details>
<summary>Original trigger, cause and regression check</summary>

Find the $375 transfer review in chat and compare the two transaction buttons below Review grouped decisions.

**Why** · Only account references receive a specific display label. Transaction links fall back to the record type.

**Check** · Check both visible and accessible names, keyboard activation and destination identities for paired transfers and missing metadata.

</details>

### 48 · Mail · The Unread view still has the Inbox heading

**Partial** · Chromium at 1440 × 900 · [page-title.ts](../../apps/mobile/src/features/shell/page-title.ts#L103) · [Plan B](../implementation/plans/2026-12-29-app-reliability.md#b-composer-and-history)

Starred, Sent, Drafts and Snoozed now have matching titles. Unread still displays Inbox above its Unread selector at /mail?unread=1.

<details>
<summary>Original trigger, cause and regression check</summary>

Select Starred, Sent, Drafts, Snoozed and Unread one after another. Compare the page heading with the selected mailbox.

**Why** · The title reads view only. The sidebar and scope selector also understand the unread query flag.

**Check** · Check each mailbox via a sidebar click, its original URL and reload. Header, selected sidebar row and filter agree.

</details>

### 50 · Memory · Memory offers sharing on browsers that cannot share

**Open** · Chromium · [screen.tsx](../../apps/mobile/src/features/knowledge/screen.tsx#L534) · [Plan O](../implementation/plans/2026-12-29-app-reliability.md#o-page-and-host-capabilities)

At 390 and 1280 px an enabled Share memory export repeated the existing warning that sharing is unavailable.

<details>
<summary>Original trigger, cause and regression check</summary>

Open Memory in the browser. Read the text under Share memory export and press the enabled row.

**Why** · Rendering checks pending state but the command requires iOS.

**Check** · A browser offers a working permitted download or one explanation. On cancellation, failure or lost access, do not advance the cursor.

</details>

### 51 · Messages · Messages and Decisions identify themselves as Today in the header

**Open** · Chromium · [current-workspace.ts](../../apps/mobile/src/components/current-workspace.ts#L11) · [Plan O](../implementation/plans/2026-12-29-app-reliability.md#o-page-and-host-capabilities)

Both Messages and Decisions expose “Switch workspace, Today” and “Search Today”. Messages search returned tasks, mail and calendar entries.

<details>
<summary>Original trigger, cause and regression check</summary>

At phone width, open Messages. Inspect the workspace switcher, then search for “review”. Repeat the header check in Decisions.

**Why** · A route without a workspace falls back to the first available workspace for identity and label.

**Check** · Check both routes with and without Today enabled. Announce the current page and the actual global search scope.

</details>

### 52 · Notes · Identically named choices create indistinguishable board columns

**Open** · Local API and Chromium · [pages.ts](../../packages/domain/src/notes/pages.ts#L38) · [Plan G](../implementation/plans/2026-12-29-app-reliability.md#g-notes-integrity)

The API accepted two Maria options with different IDs. The editor saved both again, and the board rendered two identical Maria groups and New page in Maria actions.

<details>
<summary>Original trigger, cause and regression check</summary>

Create a collection. Switch to Board, add a One choice field, name both options Maria, then press Done. Add a page in the first Maria column and choose the other Maria in that page’s field.

**Why** · The schema checks option IDs only. Board and picker use the unqualified display names.

**Check** · Reject new ambiguous names after trimming and case normalization. Existing duplicate choices can still be read, distinguished, renamed and saved without changing assignments.

</details>

### 53 · Notes · Notes search silently ignores terms after the twelfth

**Open** · Local API · [service.ts](../../apps/api/src/notes/service.ts#L327) · [Plan G](../implementation/plans/2026-12-29-app-reliability.md#g-notes-integrity)

Two pages matched a query whose 13th term, Reykjavik, occurred in neither. The control agenda Reykjavik returned zero.

<details>
<summary>Original trigger, cause and regression check</summary>

Create two notes containing “Remember to send the final design review agenda before the Friday meeting”. Search for that phrase plus “Reykjavik”, a word absent from both notes. Then search “agenda Reykjavik”.

**Why** · The server silently slices the token list to 12 while accepting the full query.

**Check** · Check 12 and 13 terms, repeated spaces and one absent final term. No accepted query silently drops a word.

</details>

### 54 · Rituals · A missing ritual time results in a generic form error

**Open** · Chromium · [settings.tsx](../../apps/mobile/src/features/rituals/settings.tsx#L340) · [Plan F](../implementation/plans/2026-12-29-app-reliability.md#f-editable-validation)

Clearing Time produced a generic “Check what you entered” alert. It remained after entering 08:15 and opening Add step.

<details>
<summary>Original trigger, cause and regression check</summary>

Change the title, clear the Time field and choose Save changes. Fill a valid time and open Add step.

**Why** · The editor special-cases unnamed steps but loses the time field path when handling validation failure.

**Check** · A blank required time focuses Time, reports its requirement and sends no write. A corrected time clears that problem. Optional reminders may stay blank.

</details>

### 55 · Settings · The Active switch on a completed goal cannot be turned off

**Open** · Chromium · [logic.ts](../../apps/mobile/src/features/goals/logic.ts#L11) · [Plan C](../implementation/plans/2026-12-29-app-reliability.md#c-goal-writes)

A completed goal opened with Active checked. Turning it off enabled Save, then failed with “Provide at least one goal change.”

<details>
<summary>Original trigger, cause and regression check</summary>

Set a goal’s progress to 100% and save. Reopen it under Completed, switch off Active, and select Save changes.

**Why** · At 100% the status is always completed, yet the draft tracks a switch the patch discards.

**Check** · A completed record cannot submit a no-op. Lowering progress supports reopening. Verify active and paused transitions independently.

</details>

### 56 · Settings · Save changes covers Profile switches

**Open** · Chromium · [form-save.tsx](../../apps/mobile/src/components/forms/form-save.tsx#L49) · [Plan N](../implementation/plans/2026-12-29-app-reliability.md#n-action-placement)

The shorter Profile moved the overlap. Save now covers Mail at 320 and 390 px and Calendar at 768 and 1280 px. Center hit tests miss the switch.

<details>
<summary>Original trigger, cause and regression check</summary>

Open Profile at the top of the page and look at the first visible workspace toggles. Check which control receives a tap at each switch’s center.

**Why** · An absolute footer sits over live form rows. Padding at the end of the form only helps after scrolling.

**Check** · Check the top, middle and end of the form, with and without a validation alert. Verify each visible switch receives its own tap.

</details>

### 59 · Settings · Mail, Finances and Friends announce that tasks are loading

**Open** · Chromium · [ui.tsx](../../apps/mobile/src/features/tasks/ui.tsx#L69) · [Plan P](../implementation/plans/2026-12-29-app-reliability.md#p-progress-and-loading)

With reads delayed, the accessibility tree announced Loading tasks four times in Mail, three in Finances and once in Friends.

<details>
<summary>Original trigger, cause and regression check</summary>

Open each page and inspect the accessibility tree while its content loads.

**Why** · The task-specific loading label is embedded in a shared state component.

**Check** · Delay each read, inspect the accessible name and verify that retry and empty states retain their own actions.

</details>

### 60 · Setup · An obsolete verification warning covers Connect an agent

**Open** · Chromium · [account-setup.tsx](../../apps/mobile/src/features/shell/account-setup.tsx#L221) · [Plan P](../implementation/plans/2026-12-29-app-reliability.md#p-progress-and-loading)

At 390 × 667, backing out of Calendar verification and proceeding with Tasks alone left “Still waiting for verification” over Connect an agent on the ready screen. Reload cleared it.

<details>
<summary>Original trigger, cause and regression check</summary>

Choose Tasks and Calendar. On the verification step, continue without verifying. Go back promptly, deselect Calendar and continue with Tasks alone.

**Why** · The asynchronous warning survives the step and selection that required it.

**Check** · Check a fast Back, a late result, removing Calendar, proceeding and reloading. A current verification failure must remain actionable on its own step.

</details>

### 61 · Tasks · Identically named projects cannot be distinguished in the sidebar

**Open** · Chromium sidebar and accessible names · [sidebar.tsx](../../apps/mobile/src/features/shell/sidebar.tsx#L189) · [Plan K](../implementation/plans/2026-12-29-app-reliability.md#k-task-queries)

Both sidebar links read “Quarterly reset” visually and in the accessibility tree. They open different list and project IDs with 0 and 2 items respectively.

<details>
<summary>Original trigger, cause and regression check</summary>

Open the two Quarterly reset links in the sidebar. Compare their accessible names, lists and contents.

**Why** · Sidebar rows use only the project name even when the same name exists in multiple lists.

**Check** · Render two identically named projects in Personal and Work. Verify unique links and correct destinations by keyboard and accessible name. Leave unique project names unchanged.

</details>

## Passed on main · 12 regression checks

Headings below describe the original symptoms. The current results explain why they leave the fix list.

### 03 · Mail · Starting a new message silently discards edits to an open draft

**Passed** · Chromium at 390 × 844 · [browser-workspace.web.tsx](../../apps/mobile/src/features/mail/browser-workspace.web.tsx#L403) · [Plan B](../implementation/plans/2026-12-29-app-reliability.md#b-composer-and-history)

With a saved draft open and edited, the New message button count was zero. The draft occupied the full pane.

<details>
<summary>Original trigger, cause and regression check</summary>

Open an existing draft. Edit the message without pressing Save draft. Tap the floating plus, close the new message using its X and reopen the original draft.

**Why** · The Drafts pane reports whether its editor is open. The floating action now observes that state.

**Check** · No compose button covers an open draft. Closing an unchanged draft makes New message available again.

</details>

### 21 · Finances · A saved Financial profile link lands on the Settings index

**Passed** · Chromium direct profile link at 390 and 1280 px · [workspace-page.tsx](../../apps/web/src/features/finances/workspace-page.tsx#L84) · [Plan J](../implementation/plans/2026-12-29-app-reliability.md#j-ledger-queries)

The saved /finances/profile URL settles on /finances/setup?section=profile with the Financial profile heading and form.

<details>
<summary>Original trigger, cause and regression check</summary>

Open /finances/profile and wait for the redirect to finish.

**Why** · The current alias redirects to the specific setup section.

**Check** · On a cold direct visit and refresh, wait for the Financial profile heading and real fields at both sizes.

</details>

### 27 · Mail · Tabbing through a saved draft scrolls the app header and navigation away

**Passed** · Chromium keyboard at 390 × 844 and 1440 × 900 · [mailboxes.tsx](../../apps/mobile/src/features/mail/mailboxes.tsx#L203) · [Plan B](../implementation/plans/2026-12-29-app-reliability.md#b-composer-and-history)

Tab from Cc through Review and send left document scrollY and banner top at zero throughout. Previous offsets were 423 px and 279 px.

<details>
<summary>Original trigger, cause and regression check</summary>

Open Archived dinner invitation in Drafts. Tab from Cc through Subject and Message to Snippets, Discard draft and Save draft.

**Why** · The list and composer now have bounded panes and the draft owns the narrow screen.

**Check** · Tab through all fields and actions in each layout, including a resize. The document never scrolls away from the header.

</details>

### 29 · Notes · Search Notes stops working inside a page and in Trash

**Passed** · Chromium at 1440 × 900 · [search-results.tsx](../../apps/mobile/src/features/notes/search-results.tsx#L10) · [Plan G](../implementation/plans/2026-12-29-app-reliability.md#g-notes-integrity)

Searching calendar in Recent, inside a page and in Trash returned Open Planting calendar in all three contexts.

<details>
<summary>Original trigger, cause and regression check</summary>

Search for “calendar” in Recent, open Planting calendar, and repeat the same search with the header button. Try Search Notes in Trash as well.

**Why** · The new Notes overlay provides a query even when there is no local list to filter.

**Check** · The header returns matches and an explicit empty state in each context without navigating away from the active page.

</details>

### 30 · Rituals · Export ritual data fails after the server returns the file contents

**Passed** · Chromium · [settings.tsx](../../apps/mobile/src/features/rituals/settings.tsx#L108) · [Plan O](../implementation/plans/2026-12-29-app-reliability.md#o-page-and-host-capabilities)

At 390 and 1280 px the browser downloaded nohmi-rituals.json. Both files parsed with definitions and occurrences.

<details>
<summary>Original trigger, cause and regression check</summary>

Choose Export ritual data in desktop or phone Chromium. Observe the export response and whether a download is offered.

**Why** · The web path now calls downloadText before native file creation.

**Check** · Parse an actual download on web. Test native cancellation and cleanup separately.

</details>

### 31 · Search · The search field shrinks to zero width on eight screens

**Passed** · Chromium + WebKit · [shell-frame.tsx](../../apps/mobile/src/features/shell/shell-frame.tsx#L270) · [Plan O](../implementation/plans/2026-12-29-app-reliability.md#o-page-and-host-capabilities)

Across 64 checks on eight routes and four widths, the narrowest input was 70 px. Transactions at 390 px grew from 0 to 140 px.

<details>
<summary>Original trigger, cause and regression check</summary>

At 320 px wide, open the magnifier in each header and type “review”. Inspect the focused input. Repeat at 360, 375 and 390 px.

**Why** · The narrow title yields its space while search is open.

**Check** · Measure the focused input at 320, 360, 375 and 390 px and verify all six letters of “review” survive.

</details>

### 33 · Settings · Leaving Profile silently discards pending edits

**Passed** · Chromium · [profile.tsx](../../apps/mobile/src/features/settings/profile.tsx#L93) · [Plan B](../implementation/plans/2026-12-29-app-reliability.md#b-composer-and-history)

At 390 and 1280 px, declining the discard prompt kept Alexandra Morgan in the Name field. Both Back to Settings and Connections were guarded.

<details>
<summary>Original trigger, cause and regression check</summary>

Change First name from Alex to Alexandra. Use Back to Settings on a phone or Connections in the desktop sidebar. Return via browser Back.

**Why** · Profile now registers useKeepEdits and in-app exits invoke leavePage.

**Check** · Cancel each exit and verify the route, draft and focus remain usable. Confirm once to leave.

</details>

### 37 · Sign-in · An incomplete email is reported as a connection problem

**Passed** · Chromium · [sign-in.tsx](../../apps/mobile/src/features/auth/sign-in.tsx#L30) · [Plan F](../implementation/plans/2026-12-29-app-reliability.md#f-editable-validation)

At 320, 390 and 1280 px, alex@ produced an email-specific correction. No sign-in request was issued.

<details>
<summary>Original trigger, cause and regression check</summary>

Enter alex@ with a nonempty password and choose Sign in. Compare with submitting the empty form.

**Why** · The sign-in form now checks the address before requesting authentication.

**Check** · Incomplete address gives field guidance and no POST. Test invalid credentials and genuine outages separately.

</details>

### 46 · Finances · Custom spending dates reset to today on refresh

**Passed** · Chromium choose custom October, switch to Rhythm and reload · [spending.tsx](../../apps/mobile/src/features/finances/spending.tsx#L735) · [Plan J](../implementation/plans/2026-12-29-app-reliability.md#j-ledger-queries)

Oct 1–31 2026, the URL from and through values, both inputs and the $4,637.39 total survived reload.

<details>
<summary>Original trigger, cause and regression check</summary>

Choose Custom dates, enter Oct 1–31, 2026 and select Rhythm. Reload the page.

**Why** · The spending route persists the custom dates in parameters.

**Check** · Set custom dates, switch charts, hard refresh and reopen the URL. Assert exact bounds and totals independently of chart selection.

</details>

### 49 · Mail · Very rapid input drops characters from the search query

**Passed** · Chromium at 390 × 844 · [page-search.ts](../../apps/mobile/src/components/page-search.ts#L39) · [Plan B](../implementation/plans/2026-12-29-app-reliability.md#b-composer-and-history)

“review” at 0 and 70 ms per key, “workshop review” at 1 and 10 ms, and “shipping” at 0 ms all matched exactly and retained focus.

<details>
<summary>Original trigger, cause and regression check</summary>

With the composer closed, type “review” with no delay between key events, then at 70 ms. Repeat with “workshop review” at 1 ms and 10 ms.

**Why** · Mail now uses the same pending text mechanism as Tasks and Accounts while the route catches up.

**Check** · Repeat the timing matrix and verify that slower route updates never overwrite newer input.

</details>

### 57 · Settings · An invalid start time exposes a technical validation error

**Passed** · Chromium · [profile.tsx](../../apps/mobile/src/features/settings/profile.tsx#L249) · [Plan F](../implementation/plans/2026-12-29-app-reliability.md#f-editable-validation)

Entering 25:90 now reports “Day starts needs a time such as 09:00.” No NaN error was shown.

<details>
<summary>Original trigger, cause and regression check</summary>

Replace Day starts with 25:90 and choose Save changes.

**Why** · The form checks the parsed value and names the invalid field.

**Check** · Reject malformed values with actionable field guidance, preserving the valid end-of-day boundary.

</details>

### 58 · Settings · Desktop App changes the navigation and removes the Notes shortcut

**Passed** · Chromium · [web-page.tsx](../../apps/mobile/src/features/settings/web-page.tsx#L78) · [Plan O](../implementation/plans/2026-12-29-app-reliability.md#o-page-and-host-capabilities)

At 1366 px, Profile and Desktop App both had Notes, Account menu, Friends and Devices. The navigation frame stayed mounted visually.

<details>
<summary>Original trigger, cause and regression check</summary>

Open Profile in the desktop browser, then navigate to the Desktop App settings URL and compare both navigation columns.

**Why** · Desktop content now renders within the common browser settings frame.

**Check** · Compare the workspace rail, account controls and settings links before and after opening Desktop App.

</details>
