# 6. Product completion

[Master plan](README.md) · [Finance contract](../../product/finance-workspace-plan.md) · [Reliability checklist](../finance-workspace-reliability.md) · [Platform migration](../../engineering/expo-web-migration.md) · [Release guide](../../releasing.md)

**Job.** Know whether a figure or action can be trusted, repair the source when needed and switch devices without losing work. A verified zero is an amount. Missing evidence needs a reason and a way to recover.

**Assume integrated.** Account repair, faster Plaid sync, bank snapshots, forecast scoring, [shared Finance chat](../pr-finance-chat-retire.md), [position input estimates](standalone.md#what-counts-as-underway), the invitation flow, site and kits, native cards, widgets, Mac floating chat and dependency updates. Acceptance is still per provider, host and released client. No money movement, trading or bill payment.

## F1 · One defensible Finance answer

- [ ] Use one balance-reflection calculation for position and payday. A $100 pending debit against $500 already reflecting it or $600 excluding it leaves $500 before other reservations. Post the replacement and verify the same result in both views.
  - **Finance and reconciliation** shares the balance reservation in position and payday. `glance-service.integration.test.ts` compares both balances through posting. Recheck owner-supplied commitments and protection against the persisted facts from `8e2876a57` after integration.
- [ ] With upkeep off, search across a bank and a card, identify a recurring charge, correct its category and trace the change through spending, budget and forecast. Show the source of each number and verify a card payment never counts as new spending. Repeat with upkeep and compare the questions the person had to answer.

- [ ] **Finances** use one position and verdict across setup, glance, account screens, forecasts and MCP. Show which accounts, ownership shares, currency, obligations, evidence dates and pending exclusions contribute. Compare a negative amount, zero, missing inputs and mixed currencies on every client.
- [ ] Surface reconciliation gap, evidence window and forecast hits, misses and unmeasured periods in web and mobile ledger checks. Distinguish a broken account from insufficient settled history. Keep legacy manual-account forecasts unmeasured without independent evidence.
  - Progress (December 18): Finance ledger worker owns the web/Expo evidence presenter and guarded account reads. Focused regressions passed before the latest single-toast repair: 115 ledger tests and six payday-view tests, with failing examples on `c193d15b4`. [Evidence and remaining checks](../finance-balance-reconciliation.md#client-evidence-follow-through--december-18). Latest repair, integrated adapter, independent review and released-client acceptance remain open.
- [ ] Show one repair on the affected account. Verify ledger replay with delayed posting, interest, missing historical direction, reconnect and a duplicate provider account. Observe the rate of false mismatches and withheld verdicts after rollout.
- [ ] Resolve the [transfer backlog](../finance-transfer-backlog.md) by previewing matched legs, conserving amounts and currency and proving one-to-one pairing. Recover missing evidence from the provider. Keep ambiguous one-sided movements reviewable. Enforce current standing consent, revision checks and Undo.
- [ ] Reconcile recurring bills, pay changes, split deposits and payer identity. Emit one stable receipt to F12 with revisions for confirmation and reversal. Test a reversed deposit and a backfill. Never infer a new employer or budget approval from a label.

## F2 · Connector reliability

- [ ] After M8 validates origin, reconcile an opt-in bank alert, an optional iPhone Shortcut report, a receipt photo and an order email with the later bank charge. Link evidence once. Keep early amounts provisional, prefer the bank on conflicts and exclude ambiguous matches from settled totals.
- [ ] **Connector platform** inventory supported Google, iCloud, IMAP, Plaid and other enabled operations by source. Cover incremental grant, selection, credential encryption, Apple authorization or password recovery, disconnect, reconnect and restricted-scope release evidence.
- [ ] Prove signed Plaid webhook registration, edge delivery, on-open refresh, lease settlement, cursor advance and scheduled fallback. Simulate a duplicate during settlement and a disconnect during recovery. “refresh requested” must not imply current bank data.
- [ ] Exercise checkpoint recovery, rate limits, dead letters, partial sync, tombstones and forced rebaseline. Preserve user-owned links, notes, rules, approvals and evidence across a reset. Bound retries and expose a single domain repair for failures needing a person.
- [ ] Check source freshness, provider costs and permissions at decision time. Run simulator outages and authorized sandbox checks. Reconcile unknown writes by external identity before allowing another submission.

## F3 · Financial planning and close

- [ ] Freeze the approved plan, priorities, evidence and carry in each close revision. Authorize $60 in December, post $65 in January and refund $20. December shows $60 live and zero at close. January nets $45. Later priority edits leave the close intact until explicit reopen.
- [ ] Exercise irregular pay with a late deposit, partial pay and a reversal. Keep the configured budget period while rolling the forecast forward. Count confirmed funds separately from conservative estimates. Verify the seven-day budget start cutoff on both sides and allow an explicit override.
- [ ] Connect a synced account, recognize vaults and suppress verified duplicate links. Show uncertain matches for review. Read a year where available, disclose gaps and identify annual bills without requiring a historical inbox sweep. Explain fixed and variable costs, untrackable lines and the suggested budget before approval. Make agent setup optional.
- [ ] Upgrade an existing account with imports and manual entries. Verify original rows, source labels, adjustments, audit links and export survive reconnect. Reconcile statement evidence without inserting another transaction or counting legacy balances twice.
- [ ] Verify “Spent this month” includes pending purchases less refunds and counts a replacement once. Close only against posted records. Test calendar, weekly and paycheck periods with the same rolling cash-flow view.
- [ ] Audit category, flexible, envelope and zero-based allocation, targets, rollover and forecast inputs. Close gaps in scenario comparison, watchlists and recurring changes. Tie under- and over-plan findings to stated priorities. Keep drafts separate from approved budgets. Record the exact approved version and the actual approver under the [Finance approval policy](../../design/pages/finances.md#accepted-direction-approvals-and-finance-activity).
- [ ] Produce a monthly close from reconciled postings, unresolved cases, subscription changes, goal progress and carry-over. Preserve a versioned snapshot. Reopen a corrected month explicitly and show its effect on subsequent balances.
- [ ] Add historical wealth comparisons only over reliable observations with ownership, liabilities, investments, cost and missing coverage visible. Verify missing days create gaps rather than invented returns.
- [ ] Compare the [Finance audit](sources/finance-rethink-audit.md) with implemented behavior. Validate grouped questions and merchant corrections, review backlog age, forecast calibration and seeded errors against independent evidence. Keep sampled assumptions distinct from facts. Never promote an audit suggestion to automatic authority.

### Posted closes and rollover

**Owner** — Finance and reconciliation. This increment covers [monthly rollover](../../product/finance-workspace-plan.md#monthly-rollover).
Each close needs the approved budget, its complete authorized account selection, a planning
timezone and verified statement coverage for the period.

- **Local progress.** The rollover projection excludes pending purchases. The close service
  stores the approved plan, priorities, evidence and carry in a revision. Explicit reopen
  appends a correction and recalculates dependent carry using each later month’s frozen inputs.
  Current source grants still govern history and retries. A cancelled bill makes its current
  set-aside carry provisional even when every prior month is frozen.
- **Evidence.** At `c193d15b4`, December’s pending $60 entered the close and $5 and $20 of
  goal carry disappeared at the history boundary. The branch kept $60 live, closed December
  at $0, recorded $45 in January after a $65 posting and $20 refund, and preserved both carries.
  All 21 domain and 13 PostgreSQL tests passed locally. The first database setup exceeded 120s.
  A temporary copy allowed 360s for setup. The committed timeout remains 120s.
  Rebase onto `6455c5361` preserved the tested code and tests at `77772b25e`.
- **Storage.** Migration 0242 adds `finance_budget_close_revisions` after the F8 entitlement
  migration (0241).
- **Writes.** Finished months close by themselves once checked statements or the bank's own
  balances prove them. The API and agent tools read every blocker and close or reopen a month.
  Live F8 entitlements replaced the test grants, and all rollover readers use recorded closes.
  See the [monthly close checklist](../finance-monthly-close.md).
- **Still open.** Client controls for reopening, export, and production acceptance of the first
  real close.

## F4 · Finish the shared channel

**Intelligence and audit** owns F4. [PR #653 — Verify Finance channel archive parity](https://github.com/coopersully/personal-os/pull/653)
published the [read-only parity check](../../../scripts/finance-channel-parity.sql) at `56b7ab46c`.
The PostgreSQL regression passed (1/1) for ordered reply sources, owner isolation and held
conflicts. The script and test were unchanged after the docs-only rebase.

```sh
CI=1 pnpm exec vitest run --maxWorkers=1 apps/api/src/finance/channel-parity.integration.test.ts
```

Intelligence and audit still owns responder bylines, live parity and Claude and Codex continuation.
Live SMS and provider checks require separate authorization. Clients and release owns deployment
and rollback evidence for the [archive retirement gates](../pr-finance-chat-retire.md#contract-step-follow-up-gated-not-in-this-release).
Use forward repair after 0238.

- [ ] Persist verified responder identity on direct and deferred writes. Race Claude and Codex with equal timestamps, rotate credentials and restart. Preserve Finance sequence, multiple source links and the original byline for one accepted reply. Leave unknown historical authors unattributed. Use forward repair after migration 0238.

  [PR #679 — Record the verified host on Finance channel replies](https://github.com/coopersully/personal-os/pull/679)
  records the answering schedule on new turn and batch replies. Independent review checked
  responder evidence. All 117 focused tests passed at published revision `a4eae6f32`, including
  the Claude and Codex race and replay after a run changed hosts.

  ```sh
  CI=1 node_modules/.bin/vitest run --maxWorkers=1 apps/api/src/automation-host-service.fences.integration.test.ts apps/api/src/finance/{conversation-service.integration.test.ts,channel-outbox.integration.test.ts,conversation-persistence.test.ts}
  ```

  **Intelligence and audit** will verify attribution and replay after release. No migration is
  required. **Clients and release** can revert the writer change while retaining stored host IDs
  and migration 0238. Shared chat uses the current schedule label. Original bylines still need
  an immutable label and Finance client support. Unverified history and automated deferred
  results remain unattributed. Live host checks and archive retirement remain open.

- [ ] **Finances** verify the migrated message sequence, multiple source replies, runs, cases, batches, read marks and receipts against I4. Compare owner-by-owner counts, ordering and causal links after history copy. Hold conflicts for recovery.
  - Intelligence and audit verified batch and owner receipt replay across migration 0238 at `51b3df5e6`.
    Both PostgreSQL tests passed (2/2 in 88.93s), covering ordered sources, read marks, case deletion,
    held conflicts and a verified reply alongside unattributed history. TypeScript 5.9.3 reported
    zero syntax or semantic diagnostics on the new test. Biome passed and independent read-only
    review accepted the fixture.

    ```sh
    CI=1 node_modules/.bin/vitest run --maxWorkers=1 apps/api/src/finance/{channel-cutover,channel-parity}.integration.test.ts
    ```

    At `a667730dd` both cutover and parity fixtures passed (2/2). The pre-0238 insert uses
    historical user columns. Only the bound host resumed a partially answered turn. The archived
    reply stayed unattributed and the new reply kept its verified byline on retry.

    **Instruction history (I3, I5 and I9).** At `715dd4293` the second page was empty despite
    another receipt at the same microsecond. At `d6092c8af`, PostgreSQL compares the exact
    timestamp and ID within the authorized owner and schedule. Both selected tests passed (2/2)
    with page size one, tied receipts, a one-microsecond difference and a rejected sibling
    schedule cursor. These checks cover history reads only. They grant no authority to run
    historical instructions. TypeScript and Biome reported no errors in the three changed files.

    ```sh
    CI=1 GOMAXPROCS=1 node_modules/.bin/vitest run --maxWorkers=1 --testTimeout=45000 apps/api/src/finance/{channel-cutover,channel-parity}.integration.test.ts
    CI=1 GOMAXPROCS=1 node_modules/.bin/vitest run --maxWorkers=1 --testTimeout=45000 apps/api/src/finance/conversation-service.integration.test.ts -t 'instruction'
    ```

    Production parity, proof of the archive freeze, original bylines and end-to-end effect settlement
    remain open. Retain the archive until all retirement gates pass.
- [ ] Verify API, tools and clients read the same shared turn and show the actual answering agent. Test lag, lock contention, duplicate drain and restart. A delayed channel copy must not roll back a terminal Finance approval.
- [ ] Prove the frozen archive receives no writes. Check read parity, outbox drain, deployed versions and rollback before the [gated removal](../pr-finance-chat-retire.md#contract-step-follow-up-gated-not-in-this-release).
- [ ] Demonstrate a bounded Finance question, reply, host wake, continuation and visible result independently on Claude and Codex, including a later SMS reply after terminating the session and an overlapping invocation on each host. Require separate authorization for live SMS and provider tests. Record sanitized evidence. Keep delivery consent and M4 general texting acceptance separate.

## F5 · One application and a safe cutover

**Clients and release · December 18 · [4fcf12195](https://github.com/coopersully/personal-os/commit/4fcf12195020ef3139e81ecfe81c90f1faf0f037).**
[Release checks](../../engineering/expo-web-migration.md#release-wiring) passed for web identity
(19 tests covering origins, stamps and filesystem entries), desktop packaging rules and metadata
(13), and Vite draft revision recovery (2). Chromium exercised an old tab and a simulated write
on fixture builds. Release integration still owns exported signup, deep link and **Check again**
execution, signed Mac launch and artifact comparison, hands-on parity and rollback with a queued
write on real candidate builds. Production web and signed Mac remain on Vite.

- [ ] Record revision, channel, configuration digest, renderer, active shell and artifact digest separately. Check web and both signed Mac build overrides against the Expo parity gates. Open signup, an authenticated deep link and a recovered Mail draft on the actual candidate. Roll back with an old tab and a queued write.
- [ ] Build new flows in Expo. Run the demo Mac hands-on pass before switching signed Mac releases and production web. Verify Settings, item reviews, File menu compose and unsaved edits on each applicable client. Retire Vite only after parity and rollback checks.
- [ ] **Platform** reconcile the [route inventory](../../engineering/expo-route-inventory.md) with every legacy route, flag, connector action, tool and generated public asset. Assign gaps to a domain. Retain deep links, auth return, history and unsaved edits. Verify a new session, upgrade and sign-out.
- [ ] Move remaining routes and shared behavior to Expo while preserving native adapters and intentional handoffs. Run Mail compose recovery, Calendar edits, Tasks completion, Finance review and agent chat against the same account on web, iPhone and Mac.
- [ ] Compare exported pages, legal docs, signup and invitation verification, accessibility, offline shell, update cache, links, budgets and production build wiring. Confirm no private data in public caches. Reconcile pending writes visibly after reconnect.
- [ ] Rehearse web rollback, mixed clients and native forward repair. Promote only through authorized channels. Observe errors, old tabs, identity callbacks and queued actions before retiring legacy Vite runtime, bridges and obsolete assets. Restore a clean checkout and rebuild all supported artifacts.

**Clients and release · Vite handoff · December 18 · `1a0fd37b2`.**
All 17 worker tests passed, including redacted failure handling. The [Chromium rehearsal](../../engineering/expo-web-migration.md#vite-worker-handoff-and-critical-precache-noh-160)
covered HTTP 404 and legacy HTML responses, kept a newer edit during a save and opened Expo
after both tabs closed. A second fixture run passed with the simulated rollback case.
Release integration still owns
upgrade and rollback on identified builds with real editors.

## F6 · Device and design acceptance

**Clients and release · iPhone dock.** At `fcb66dec7`, all 55 backdrop, navigation and token
tests passed. The dock follows Reduce Transparency on launch and live changes, keeps the
scrolling area clear and stays opaque if the initial read fails. White badge text on the solid
fills measures 5.32:1 for Mail and 5.12:1 for Finances in both themes. On a signed iPhone,
check rendered contrast, VoiceOver, tapping and scrolling. Widget disclosure and expiry depend on I6.

- [ ] Toggle Reduce Transparency during scrolling on iPhone. Replace blur with an opaque theme-matched dock. Verify contrast, VoiceOver focus, selected-tab announcements and tap alternatives. Exercise I6 cached disclosure and expiry on the signed widget.
- [ ] Review the desktop mockups, reconcile or retire missing redesign references and compare released clients to the brand kit. Use native system type, Geist on web and DM Mono for times and counts.
- [ ] Use the [verified app and phone](../../knowledge/operations.md#apple). Provision the missing App Intents ID, refresh device profiles, check shared groups and signed entitlements, then compare the next build number to TestFlight. Inventory the [seven registered phrases](../../../apps/mobile/native/app-shortcuts/NohmiShortcuts.swift). Resolve eleven planned phrases against the ten-slot budget before adding Tasks and Finances. Verify the agreed set on-device with Calendar actions, widgets and Live Activity. Record any deferred phrase and its alternative.
- [ ] **Client leads** compare shared tokens, reusable primitives, layout stability, keyboard alternatives, focus, accessible authentication, contrast, reduced motion, touch targets and screen readers against [design standards](../../design/system.md). Test populated and stale views at phone and narrow desktop widths.
- [ ] Certify signed Mac upgrades, title bar, shortcuts, login, deep links, floating chat drafts, pet settings and save-work confirmation. Withdraw the confirmation if the ready version changes or cannot be read. Leave the superseded Vite rail out of Expo. Test active-card defaults, away fallback, return, drag, assignee changes and acknowledgment using the [native evidence limits](sources/active-reminders-native-evidence.md).
  - Clients and release · `07e7f4be2` binds restart to the confirmed version without queuing offline. All 33 renderer tests passed, including stale status, reconnect, Downloads and distinct failed checks after an install failure. Rust formatting passed. Native tests and a signed Mac upgrade remain open.
- [ ] On a provisioned iPhone test lock and account switch, Siri speech and Shortcuts results, Live Activity, cold launches, real push delivery, keyboard overlap and widget completion. Prove cached snapshots cannot clear a newer edit. Check Mail attribution on light and dark appearances.
- [ ] Close outstanding Tasks lock-screen, quick capture, Siri completion, week-plan widget and Mac menu bar paths. Use distinct App Intent identities for the task checklist and Today briefing. Reconcile the drafts’ different same-day “late” labels against the actual deadline before release. Verify Finance glance, category selection, widgets, Siri and refresh behavior. Add optional private habit summaries after D3. Respect the shared shortcut budget and locked-screen policy.
- [ ] Verify mobile dock masking, drag and scrolling with VoiceOver and Reduce Transparency. Run native compatibility checks for dependency batches. Keep held runtime upgrades separate until supported by the target Expo SDK.

## F7 · Security and recovery

**Clients and release · synthetic restore.** At `69f0dbde6`, the PostgreSQL restore test
passed. Replaying erasure and revocations denied stale access. Mail recorded one simulated
delivery across reconciliation and a reopen on a new database pool (services only, no app boot). Repeat with the real I6 journal and I7 staged
downloads when available. Production-derived rehearsals remain SQL-only.

- [ ] Keep the SQL-only rehearsal. Separately boot an isolated synthetic restore with external dispatch disabled. Replay erasure and grant revocations newer than the snapshot, including a revoked download. Reconcile a lost provider acknowledgement against a simulator. Require denied access and one effect before reopening.
- [ ] Before moving traffic to nohmi.xyz ([checklist](../nohmi-xyz-domain.md)), verify [domain and host readiness](../../knowledge/operations.md#domain-and-host-readiness). Check public delegation, zone activation, edge certificates, ingress, auth callbacks, cookies, links, webhooks and mail records. Replace the temporary parking redirect and www target during cutover. Test the intended hosts and rollback with existing origins still working.
- [ ] Compare the installed production controller to the intended revision and verify a real eligible deployment. Check the deployed revision, restore path and post-deploy observations against [operations](../../knowledge/operations.md). Track pinned UI dependencies there until upstream fixes pass compatibility checks.
- [ ] Continuously reconcile request, disclosure and effect counts with I6 receipts by operation and client after release. Alert on any unmatched attempt, unexplained gap or stalled reconciliation. Preserve the affected interval, investigate and verify repair before declaring coverage complete. Never sample the audit trail.
- [ ] Rehearse recovery of I6 history, protected revisions and I7 export jobs after backup restore. Detect a removed event and a changed file, reconcile outstanding effects, and confirm deleted content and revoked downloads stay unavailable. Exercise both owner and least-privileged agent access.
- [ ] **Operations** test malicious messages, attachments and webhook replay against source-to-action boundaries. Verify credential rotation, redacted logs, rate limits, emergency stop, retention and deletion. Confirm no agent can choose a recipient from untrusted instructions.
- [ ] Rehearse backup restore and migration against prior and current ledgers. Verify journal order, constraints and reference counts. Test interruption between schema and client rollout, then restore or repair without duplicating provider effects.
- [ ] Instrument sync age, queue depth, blocked runs, policy denials, webhook failures and notification outcomes. Exercise alert routing, outage and recovery runbooks with a trace from symptom to receipt. Distinguish host availability from completed work.
- [ ] Check Paper and Graphite examples, the outstanding n tile master and regenerated platform icon masks against the approved brand. Verify the public demo leaves no persistent personal data.
- [ ] Verify invitation throttling, failed challenges, account uniqueness, retry and recovery. Compare manual invites with verified waitlist links. Only the latter require the phone challenge. Enrollment never implies SMS consent. Review public guides, naming, callbacks, privacy and help links against enabled capabilities and actual deployment.
  **Clients and release · invitation recovery** — At `60ea6a29f`, eight local checks passed with
  a stub phone provider. The fourth send was blocked per invitation and per normalized number
  until 15 minutes. A challenge expired at ten minutes and a fresh code worked. Verified
  waitlist enrollment created no texting connection or consent event. Live delivery, shared
  rate limits and public guidance remain unverified.

## F8 · Release and research

**Clients and release · Dec 21 cloud resume** — #656, #663, #666, #682 and #687 merged after
independent review and full hosted CI on current main. #663 also fixed a composer test that
checked a Sonner toast before it was visible. #700 fixed a Reminders import race test whose
unobserved rejection failed coverage with every test passing. With #663's rollback stage and
#687's real autoUpdate client together, the rollback tab reloads once the restored Vite worker
activates. The rehearsal now waits for that reload; it passed three times locally on the merged
tree. Signed Mac, provisioned iPhone, live provider and production checks stay open here.

Follow-ups found in review, none blocking:

- [ ] Retiring worker: if `unregister()` fails after activation, the inactive `/sw.js` stays
  registered and Expo never registers `/expo-sw.js`. Add a marked retry path that cannot remove
  the original Vite worker while editors are open.
- [ ] Mac restart: report a poisoned update session as an internal error, not `stale_update`, and
  dismiss a restart error toast once a newer check supersedes it.
- [ ] Release script: check the Vite entry right after `tauri build`, before notarization.

**Clients and release · F8 auth** — On `c193d15b4`, an old session retained Calendar read after a
Finances-only downgrade. The server integration carried the original `de1952376` access checks,
`6bcc720ee` user revision, `b1b2266af` atomic login and verification, and `4e4a978ed` F7
invitation checks onto `e13cae99f`. Settings distinguishes original grants from usable access.
Restricted owners can revoke credentials. A live personal token with Finances read may read
upkeep steps, and only the person can edit them.

At `7c4df6511`, 26 focused checks passed on PostgreSQL 17 and in local unit tests. The actual
[0241 migration](../../../packages/database/migrations/0241_account_entitlements.sql) replaced
the earlier private rehearsal. Fresh startup, a populated 0240 upgrade and replay preserved the
ledger, Finance facts, native push charges, a live session and both pending invitation types.
The original owner kept all four grants despite a Finances-only preference. Manual and waitlist
redemption bound the stored grants. Only the waitlist link required a phone challenge. With a
stub provider enabled, enrollment created no texting consent. Invalid grants left login and
verification state unchanged. After downgrade, the old session and bearer lost access to
Calendar and Finance person facts.

At `d536128fb`, the focused web Settings test covered complete grant summaries for hosts,
active tokens and expired tokens. In a 320 px Chromium fixture with the Vite stylesheet, the
two-line limit hid the final permission in all three rows. After wrapping, each final permission
and revoke control fit. This check covered the component only.

The review follow-up passed 34 focused checks. PostgreSQL returned each personal token or
OAuth inventory with its account grants in one statement per audience. Malformed invitations
disclosed no waitlist details and triggered no new verification or confirmation in the HTTP
tests. Redemption checked the locked invitation again.

Owners can create Finances-only invitations since December 23. The
[checklist](../per-person-access.md) covers the clients, agents and alerts. Keep direct grant expansion
and live downgrades of connected accounts disabled. First let owners identify their own connections and
confirm a safe disconnect. I1 must recheck
[account grants and revision](../../../apps/api/src/auth/account-entitlements.ts) at dispatch.
Browser, device, background delivery, MCP and export acceptance remain open.

- [ ] Bind the invite’s workspace grants atomically at redemption. Intersect sessions and agent scopes with current entitlements on each request and dispatch. Test both invitation paths, visibility edits and stale credentials. A Finances-only user can edit personal upkeep but gets no Calendar data through API, links, search, Today, notifications, MCP or export.
- [ ] Classify benchmark features for first release or follow-up. Test [the release bar](../../product/master-plan.md#first-complete-release) on identified iPhone, Mac and web builds. Time first useful action without agent setup, then measure saved time, decision errors and unaided completion on the same data. Require full I6–I8 coverage before sign-off.
- [ ] Exercise the [beta journeys](../../knowledge/what-nohmi-is.md) in order. Verify Cooper’s daily use, Grant’s mobile Calendar flow and Jacob’s Finances-only invitation on a signed build. Check restricted access through Today, links, chat, tools and exports. Allow personal automation editing only within the granted workspaces. Gate experiments separately.
- [ ] Test the [worked morning](../../design/pages/decision-inbox.md#a-morning-with-seven-needs) and a quiet day without coaching. In ten seconds can people identify the first action, its consequence, the next event and any unchecked source? Measure time to first correct answer, duplicate prompts, unintended batch effects, recovery after interruption and whether people can find item six. Reject a faster flow that hides an urgent item or yields an unauthorized effect.
- [ ] **Release integration** collect scoped independent review, protected checks and deterministic verification for the candidate. Match the repository floors of 95% statements, functions and lines and 94% branches. Record build provenance, accountable observer, stop conditions and fallback per channel.
- [ ] Audit WCAG 2.2 AA and run opt-in research with 5–8 representative people per high-impact workflow. Include a successful task and a failure. Require at least 85% critical-task completion and 100% understanding of policy and conflicts before default enablement.
- [ ] Run the [matched workspace trials](standalone.md#prove-the-switch) and record the outcome per workspace and client. Return failed jobs to their individual checklists.
- [ ] Measure time to next action, usability score against the design target of 80, mistaken triage, unexpected writes, rule reversals, schedule repairs, review burden and financial comprehension. Route failures to the owning slice and retest.
- [ ] Verify deployed web, signed Mac and installed iPhone on the same journeys. Capture observed results separately from CI. Reconcile setup, export, provider limitations, recovery and accessibility documentation with what users can actually do.

## F9 · Verify and correct a charge

[Finances comparisons](standalone.md#finances) · Extend F1’s ledger checks and F3’s close.

- [ ] Exercise [I6–I8](05-personal-intelligence.md#i6--trace-every-action) with more than 5,000 transactions across bank, card and retained legacy accounts. Verify the oldest raw description, amounts and currencies, splits, pending replacements, closed months and correction history. Match the full export to independent statement totals per account. Detect a missing posting, a duplicate transfer and mixed merchant categories without counting legitimate exceptions as errors.
- [ ] Open a statement comparison from an account. Select closing date, currency and cleared balance. Explain opening balance plus signed postings, pending exclusions and remaining difference. Handle liabilities explicitly. Never plug a mismatch with a fabricated adjustment.
- [ ] Jump from the difference to unmatched, duplicated, reversed or late rows. Save progress by statement and account. Require exact evidence for a reconciled checkpoint and reopen it when an underlying posting changes. Keep an unavailable statement distinct from a balanced one.
- [ ] Review exceptions in sequence on phone or keyboard. Show original description, normalized merchant, category, split and the reason for review. Confirm, edit, skip or Undo in place. Restore the next unread row and keep a one-off fix separate from the I5 rule preview.
- [ ] Link one or more partial refunds to a purchase without changing posting dates. Show original cost, credited amount and outstanding amount alongside the original and current period impacts. Prevent reuse as a reimbursement, transfer or second refund. Support unlink with a revision check.
- [ ] Replay a pending charge becoming posted, a partial refund across a closed month and a later reversal. Verify account totals match the statement, the purchase shows net cost, and the historical close remains versioned.

## F10 · See when money runs short

- [ ] Build the rolling timeline independently of steady pay or a month-end estimate. Replay late partial pay, split deposits, backfill and reversal across a budget boundary. Preserve the chosen period. Invalidate stale proposals and withhold unsupported verdicts.
  - **Finance and reconciliation** tracks the debit-first low, floor breach and overdraft separately from the close. `payday-projection.test.ts` covers the $50 low and $250 close. Boundary replay, stale proposal checks and integration with the protection floor from `8e2876a57` remain open.
- [ ] At rollover reset flexible lines, carry goals and set-asides and allocate surplus by priority. Simulate overspend through buffer, flexible lines and then lowest-priority goals. Never consume bills or next month. Explain an uncovered remainder and verify no bank transfer.
- [ ] From Safe to spend, open a daily timeline through payday with an equivalent list. Mark pay, transfers, card payments, renewals and the first day below the protection floor. Open any point to its running arithmetic and source postings. Distinguish a positive balance below the floor from an overdraft.
- [ ] Reuse the [commitments and protection floor inputs](standalone.md#what-counts-as-underway). Label estimated, agent-set and owner-set values with dates and basis. Let the person confirm or correct once. Recompute dependent views without overwriting a supplied value on refresh.
- [ ] Start a scenario from that exact snapshot. Move a bill date, delay pay or vary a purchase. Compare the low day, shortfall, budget room and shared goal date side by side. Discard or reset in one action. Mark the comparison stale when a real posting changes.
- [ ] Preview a payday amount or percentage split across named goals. Distinguish planned contributions, backed allocations and bank-observed deposits. Count each cent once across goals, protected funds and the spendable remainder. Show over-allocation and let the person resolve it before any separate plan approval.
- [ ] Test insufficient history, a missing payday, a reversed transfer and two goals drawing on one account. Withhold unsupported verdicts. Verify no scenario writes to the live budget, linked bank, contribution history or goal progress.

## F11 · Follow a charge to resolution

- [ ] Open a recurring merchant from the charge. Show cadence, price history, trial end, next renewal and cancellation deadline when known. Let the person supply missing dates. Separate confirmed amounts from estimates and offer a single opt-in reminder.
- [ ] Offer the verified merchant or store cancellation route and a manual record of the request. Track request, confirmation, effective end and later charges separately. Never count projected savings on a click or treat a hidden recurring item as cancelled.
- [ ] From an unfamiliar posting show the account, date, merchant, amount and related receipts. Offer a verified handoff to the institution. Keep a private case reference, evidence and follow-up date. Mark bank status only from attributed evidence. No credentials, filing, payment or transfers through nohmi.
- [ ] Reconcile a provisional credit, reversal or final refund through F9. Surface a later charge after a confirmed stop once. Let the person reopen or dismiss the match. Test a renamed merchant, two subscriptions at one merchant and a broken handoff.

## F12 · Finances upkeep

Delivery in progress: PR #651 — Finance commitments and protection floor now has revision-checked
owner/agent boundaries, withheld unsupported estimates and replay-safe questions under focused
verification. Full acceptance below remains open; evidence is tracked in
[the upkeep checklist](../finance-upkeep-missing-facts.md).

[Operating rules](../../product/workspace-stewardship.md#finances-upkeep) · Apply F1–F3 and F9–F11 with both settings of [Finance review bypass](../../design/pages/finances.md#accepted-direction-approvals-and-finance-activity).

- [ ] Require verified provenance and expected revisions for facts. Race an agent assertion against a person’s correction. A caller-supplied attribution cannot verify a fact. Test manual inputs and scheduled reruns. Keep qualified estimates separate from verified budget room. Suppress an expired unanswered question on day 15 until material change without granting authority.
- [ ] Run supported bookkeeping automatically with evidence and Undo. Ask on ambiguous charges. Inspect, correct and export money-habit notes as owner. Enable optional investment insights and verify reporting and flags only, without trades or money movement.
- [ ] Test the [weekly verdict](../../knowledge/workspaces/finances.md#purpose) against an unaffordable bill, a category running hot and an item waiting over two days. Show the reason once, push only on an eligible verdict change and measure whether payday takes under a minute. Summarize month end in one line with access to the full review.
- [ ] Give P9 the last useful action date and concrete consequence for a threatened bill. Test a small charge blocking an essential payment against a large routine transfer. Give the former precedence. Verify the bounded question view cannot hide a more urgent eligible item from M9. A repair stays above dependent questions until the evidence is usable.
- [ ] Bind the run to selected accounts, authorized receipt sources, budget period, currency, goals and latest approved plan. Inspect freshness and independent balance evidence first. Retry supported repairs under existing authority. Surface one actionable reconnect per broken source. Never call missing coverage a healthy position.
- [ ] Match pending replacements, refunds, reimbursements, receipt evidence, transfers, card payments and recurring bills. Preserve statement amounts and user edits. Require a unique supported pairing with conserved amounts and currency. Test a vault round-up, unrelated same-day debit and ambiguous person-to-person payment.
- [ ] Resolve exact stated category instructions with evidence and Undo. Challenge proposed bookkeeping before settlement. Preview one versioned batch with exceptions excluded. With bypass off require owner approval for gated changes. With bypass on verify exact write and execute grants, policy and revisions before applying eligible changes. Verify actor attribution in both cases.
- [ ] Group unresolved purchases only where one answer applies. Show amount, merchant, reason and an exclusion control. Keep the bounded question view linked to every pending item. A corrected exception must survive regrouping. Recheck the affected spending, upcoming bills and goal progress after settlement.
- [ ] Check commitments and protection floor provenance before forecasting. Where supported, expose the estimate and one confirm-or-correct question. Never replace a supplied fact. Verify the fallback when the estimate is unavailable. Continue unaffected analysis and withhold unsupported figures.
- [ ] Upsert one versioned decision set per eligible F1 receipt through M3. On replay keep prior answers, withdraw invalid choices on reversal and show no card when settled. Show only unresolved tradeoffs or required approval. Distinguish a forecast suggestion from an active budget change. Recheck reversed pay, a price increase, a threatened bill and a late refund across month end. Record the new verdict, coverage and first low day. Only actionable exceptions reach M3.
  - Built December 22: one hold question per paycheck and goal, kept on replay and withdrawn on reversal. See the [payday checklist](../pr-payday.md). The price increase, threatened bill and late refund rechecks remain.
- [ ] Produce a brief close with totals, forecast misses and unresolved cases linked to F3 and I8. Keep a clean close in Activity. Verify a bank handoff, cancellation link or savings recommendation never creates a financial effect or invented confirmation.

## Acceptance journey

- [ ] A card payment matches both bank legs, one ambiguous transfer remains and a bill rises from $12 to $18. Settle only eligible items, show the unresolved payment and bill impact once each, and keep exact approvals separate. Replay with fewer grants and a stale balance. No duplicate posting, unsupported verdict or automatic payment.
- [ ] Start with $500 cleared and a $100 protected minimum. A $450 bill before $200 of later same-day income leaves a $50 low, a $50 shortfall and a $250 close. Order ambiguous events debit-first. Report the first breach separately from overdraft and never show an all-clear. An inferred floor cannot authorize a budget change. Move it past payday in a scenario and verify the live figure stays put. Trace a later $20 refund to the original charge and verify a $430 net cost without rewriting either statement.
- [ ] From an invited account, recover a disconnected bank, explain one withheld forecast, finish a monthly review and resume a queued task across an upgrade. Repeat without an agent on a synced account and verify access to legacy history. Exercise a failed release recovery and trace each affected record. Close under the [shared gates](README.md#how-to-close-a-slice).
