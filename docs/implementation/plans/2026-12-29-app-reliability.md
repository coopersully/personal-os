# nohmi reliability implementation plan

**Implementation plan · December 29, 2026** · [Audit and source links](../../issues/app-reliability-2026-12-29.md) · [Specification](../specs/2026-12-29-app-reliability.md)

The 49 remaining findings have one primary owner each below. Numbers refer to the audit. A control
is one of the 12 cases that passed. Ship each change with its own regression test. A heading groups
related work and can span multiple reviews, especially where the data contract changes.

## Before changing behavior

1. Reproduce each failure with the smallest test that observes the user impact. Use fixed local dates,
   two authenticated browser contexts for concurrent edits, and the seeded API with a real database.
   For uncertain writes, lose only the response after commit. Record stored rows and audit events.
2. Extend the existing browser helpers to check field identity, caret, scroll, accessible name, text
   bounds and which control receives the tap. Assert these after transitioning and after settling.
   In the Settings recovery test wait for navigation, reload and reopen the settings before comparing.
3. Put pure dates, money and validation rules in the relevant domain modules. Keep queries and atomic
   writes in the API, route and focus behavior in the shell, and measuring in UI components.
   Share the mechanism when two callers need the same behavior. Keep policy in named feature functions.

## First release · Prevent loss, wrong values and blocked editing

Start A and B together. C can reuse the conflict response shape from A. D and H can proceed together
against the same display examples. E, F and G are independent. Prioritize the P1 paths within each
group, especially the import fix in G, before the adjacent lower-priority work.

### A. Draft deletion

**01 · Spec §1.** Extend the existing Mail update precondition through `drafts.ts`, the typed API
client, HTTP route, MCP `delete_mail_draft` and Mail service. Make deletion conditional in SQL on
owner, reviewed version, unsent status and management rules. Reuse update precision and ensure two
writes in one clock tick still produce distinct revisions. Store the created version on handled
actions. Undo without a provable match must preserve the draft. Keep system cleanup separate.

Race edit against discard and Undo. A stale discard returns conflict with the new text intact. Check
fresh discard, sent and managed rows, missing version and another account. Never fetch a fresh version
to satisfy the condition on the caller’s behalf. Start in `apps/api/src/mail/service.ts`,
`apps/api/src/routes/mail.ts`, `packages/api-client/src/features/mail.ts` and
`apps/mcp/src/tools/mail-management.ts`. Cover the separate Undo transaction in the service.

### B. Composer and history

**02, 04, 48 · Controls 03, 27, 33, 49 · Spec §2.** Move unsaved state above the list route in
`browser-workspace.web.tsx`. Separate explicit compose focus from remounts. Preserve `usePrivateMailSearch`
and the pending input in `page-search.ts`. Have the sidebar, title and search read one mailbox descriptor.
Integrate browser history with the existing `leavePage` → `leaveEditor` → `leaveConversation` path,
including cancelled traversals. Retain Profile’s `useKeepEdits` and existing dismiss guards.

Exercise new, reply and saved drafts. Type “board” slowly and rapidly, then paste. Verify all fields,
selection and attachments. Try both decisions for Back, Forward and workspace changes. Check Unread
after reload, tabbing on phone and cleanup on sign-out.

### C. Goal writes

**32, 35, 55 · Spec §1.** In Goals settings retain one create ID and normalized payload through retry.
In the service persist a bounded, immutable creation receipt in the same transaction. Compare the full
intent on duplicate ID, including defaults, independently of later edits. If identity cannot be proven,
surface a conflict. Retain a deleted-ID marker without goal content through the retry window. Expired
requests require reconciliation. Use the record version for edits and deletion, retain the editor’s
initial snapshot and revalidate any disjoint merge. Derive the toggle and dirty check
from the effective transition in `goals/logic.ts`.

Drop the first successful response. Require one goal and one creation event. Test simultaneous retries,
another owner, changed payload with the same title, two deliberate creates, conflicting descriptions,
disjoint progress edits and completed or measured goals.

### D. Transaction meaning

**06, 15, 16, 47 · Spec §3.** Extract direction resolution from `financeBalanceMovementEffect` before
the account-kind calculation. Use it in a transaction presenter shared by both ledger modes, detail,
authorized chat references and CSV. Keep balance math separate. Use `category-presentation.ts` with
split status from all active allocations. Apply currency and amount together in the API, typed query
and filter chip. Label legacy bounds without currency as applying across currencies until a unit is selected.

Assert opposite $20 legs net to zero. Replace the positive unknown-transfer expectation in
`csv.test.tsx`. Check debt, missing direction, USD versus EUR, partial and invalidated splits,
same-category reimbursements and two distinct chat destinations. Document CSV column changes.

### E. Time and recurrence

**07, 09, 41 · Spec §6.** Extract `wallTimeChoices` from Calendar into the shared time module. Reuse
it in the editor, comparison rail, keyboard, drag and recurrence. Replace silent adjustment in
`calendarMovedTimes` with a checked move result. Compare intended and actual differences and preserve
duration. In `quick-task.ts` bind clocks to explicit deadlines first. Persist intended local minute
and relative day for recurring deadlines. Resolve each occurrence from the series rule.

Replay both 2027 New York transitions, five-minute events, Undo, skip and completion. Check that
02:30 returns on March 15 and 16. Verify “today due tomorrow at 9am”, date-only tasks, independent
reminders and a zone without clock changes.

### F. Editable validation

**08, 54 · Controls 37, 57 · Spec §9.** In `repeat-draft.ts` return disabled, invalid with field
issues, or valid with a typed value. Never invoke a throwing parser during render. Use the same result
for preview and submit. Reuse field issue rendering and focus for Rituals Time. Test blank, 0, 1, 366,
367 and fractions. Correct invalid input without losing weekdays or steps or sending an invalid request.

### G. Notes integrity

**10, 28, 52, 53 · Control 29 · Spec §8.** First share lossless heading extraction between Markdown
and HTML. Round-trip 299, 300, 301 and 345 characters including markup and non-ASCII text.
Then move pin ordering into the Recent query before pagination, refresh pins on mutation and verify
sidebar, Show more and MCP offsets across 100 newer pages and tied timestamps.

Use a common tokenizer with an explicit limit. Test a missing thirteenth word in page and Trash search.
Validate normalized choice labels on writes and in the editor without preventing legacy reads.
Distinguish duplicate options during rename and verify assignments still reference the original IDs.

### H. Visible amounts

**05, 19 · Spec §3.** Give ledger header and rows one column definition and measure the available
pane against formatted content. Switch to compact mode when it cannot fit. Apply the same fit rule to
`recurring-cost-ladder.tsx`, allowing actions to wrap. Check text bounds at 768, 820, 900, 1024, 1100,
1160, 1200 and 1280 px with chat open and closed. At 320–430 px check long bill labels and larger text.

## Second release · Make lists, recovery and navigation consistent

Start I and J against D’s transaction contract. K can adopt the query lifecycle from J while retaining
its own URL grammar. L builds on E. M shares the mailbox state from B.

### I. Review and coverage

**14, 17, 22, 23 · Spec §4.** Combine flagged rows with an owner-scoped open-case existence check
in `transaction-lists.ts`. Use its inverse for Resolved. Derive question copy and actions by reason
and case ID. Keep flag, case and question counts separate. Check both Bike Shop rows, multiple
reasons, deferred flags, pagination, enrichment and final closure.

Derive one coverage result per period and account from bank evidence and retry state. Feed Glance,
diagnostics, forecast and Spending from it. Compare a five-day block with a healthy sibling account,
a real retry, a repaired period and a complete empty week.

### J. Ledger queries

**18, 20, 45 · Controls 21, 46 · Spec §5.** Keep a mounted editor while committing query parameters
in place. Cancel obsolete responses and reconcile history explicitly. Share the civil-date range
formatter in `presentation.ts`. Type 5 then 0 and “unk” then “nown” across 1.25-second pauses.
Check caret, sheet, URL and results through reload and Back. Compare one and thirteen months.

### K. Task queries

**38, 39, 40, 61 · Spec §5.** Separate destination and temporary filters in `task-workspace-url.ts`,
`view-options.ts` and the browser workspace. Preserve old `date` planning semantics and introduce an
explicit deadline order in the API, saved views and UI. Use one deadline key for sort, groups and
pagination. Reset incompatible cursors. Qualify colliding project labels using the list directory.

Keep the existing mixed-order integration test. Add deadline-only, reserved-only and undated rows
across page boundaries. Round-trip When, Reset, nested sidebar scopes and two same-name projects.

### L. Calendar layout and context

**11, 12, 13, 43, 44 · Spec §§6–7.** Give Week and Month one bounded scroll frame with pinned axes,
a compact toolbar and measured label budget. Restore offsets and occurrence focus after layout.
Share event eligibility rules between Calendar and Today with explicit personal and shared scopes.

At 844 × 390 and 320 × 568 keep at least an hour readable with comparison enabled. Check all scroll
edges, 22 and 46 px cards, overlapping lanes, overflow return, deleted occurrences, shared-only days
and cancelled events. Keep the full interval available to assistive technology.

### M. Mail availability

**24, 25 · Spec §10.** Resolve read, send and history availability per account for the reader,
picker and composer. Separate the mark-read mutation from thread retrieval. Exercise a successful
read followed by an unavailable write, a genuinely missing conversation, mixed accounts and reconnect.
Assert cached content stays readable and an unavailable sender cannot submit.

## Third release · Keep controls reachable and feedback accurate

### N. Action placement

**26, 56 · Spec §9.** Give `form-save.tsx` a measured action region outside scrolling fields.
Apply the same clearance rule to Mail’s floating Compose. Test taps across the entire Star and switch
targets at intermediate offsets, including 147 px on a 375 × 667 phone, with errors and enlarged text.

### O. Page and host capabilities

**34, 42, 50, 51 · Controls 30, 31, 58 · Spec §10.** Use a shared destination descriptor in the
shell, settings index and route resolver. Separate global search from workspace identity. Check phone
Notifications, direct links, Messages and Decisions with Today disabled. Keep the deployment location
policy and test saved-city fallback. On permitted hosts test denied and granted location.

Reuse Rituals’ `downloadText` through a file adapter with native sharing and an unavailable state.
Verify Memory authorization, redaction, cancellation, cursor retention and actual browser file contents.

### P. Progress and loading

**36, 59, 60 · Spec §10.** Derive progress semantics, heading focus and verification identity from
the active setup step and selected services. Ignore late responses after Back. Move the shared loading
state out of Tasks and require a section name. Delay reads, inspect announcements and repeat setup
after removing Calendar. No stale warning may cover the next action.

## Rollout and release checks

- For A, C and E, add storage and compatible readers first. Deploy guarded API behavior, typed clients
  and MCP schemas together. Unsupported destructive requests must fail safely with an update path.
  Backfill only verifiable intent. Test migration twice, edits during rollout and older clients.
  If rollback is necessary, disable the affected action and retain protected data and version checks.
- Run affected unit and database integration tests, then the desktop and phone Playwright cases for
  every changed group. Before release run `pnpm verify` and `pnpm test:e2e`, review changed screenshots
  in both themes, and repeat WebKit keyboard and search checks. Test installed clients for shared
  contract, notification, file, focus and calendar changes before claiming platform coverage.
- Close a finding only after the failing trigger passes against persisted state or visible output.
  Attach the result to its audit number. Rerun all 12 controls. Track conflicts, retry deduplication,
  failed moves and coverage states by aggregate counts without private text, places or amounts.


## Implementation record

See [the checks for each numbered finding and rollout notes](../../issues/app-reliability-2026-12-29.md#implementation-checks).
The implementation preserves an open composer through in-place route updates, uses existing goal
audit snapshots for retry reconciliation and reserves space for actions through normal layout.
The release checklist remains open until the full repository and installed-client checks pass.
