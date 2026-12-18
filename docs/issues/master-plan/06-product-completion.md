# 6. Product completion

[Master plan](README.md) · [Finance contract](../../product/finance-workspace-plan.md) · [Reliability checklist](../finance-workspace-reliability.md) · [Platform migration](../../engineering/expo-web-migration.md) · [Release guide](../../releasing.md)

**Job.** Know whether a figure or action can be trusted, repair the source when needed and switch devices without losing work. A verified zero is an amount. Missing evidence needs a reason and a way to recover.

**Assume integrated.** Account repair, faster Plaid sync, bank snapshots, forecast scoring, channel outbox, the invitation flow, site and kits, native cards, widgets, Mac floating chat and dependency updates. Acceptance is still per provider, host and released client. No money movement, trading or bill payment.

## F1 · One defensible Finance answer

- [ ] With upkeep off, search across a bank and a card, identify a recurring charge, correct its category and trace the change through spending, budget and forecast. Show the source of each number and verify a card payment never counts as new spending. Repeat with upkeep and compare the questions the person had to answer.

- [ ] **Finances** use one position and verdict across setup, glance, account screens, forecasts and MCP. Show which accounts, ownership shares, currency, obligations, evidence dates and pending exclusions contribute. Compare a negative amount, zero, missing inputs and mixed currencies on every client.
- [ ] Surface reconciliation gap, evidence window and forecast hits, misses and unmeasured periods in web and mobile ledger checks. Distinguish a broken account from insufficient settled history. Keep manual-account forecasts unmeasured without independent evidence.
- [ ] Show one repair on the affected account. Verify ledger replay with delayed posting, interest, missing historical direction, reconnect and a duplicate provider account. Observe the rate of false mismatches and withheld verdicts after rollout.
- [ ] Resolve the [transfer backlog](../finance-transfer-backlog.md) by previewing matched legs, conserving amounts and currency and proving one-to-one pairing. Recover missing evidence from the provider. Keep ambiguous one-sided movements reviewable. Enforce current standing consent, revision checks and Undo.
- [ ] Reconcile recurring bills, pay changes, split deposits and payer identity. Publish the P5 trigger only on eligible confirmed evidence. Test a reversed deposit and a backfill. Never infer a new employer or budget approval from a label.

## F2 · Connector reliability

- [ ] **Connector platform** inventory supported Google, iCloud, IMAP, Plaid and other enabled operations by source. Cover incremental grant, selection, credential encryption, Apple authorization or password recovery, disconnect, reconnect and restricted-scope release evidence.
- [ ] Prove signed Plaid webhook registration, edge delivery, on-open refresh, lease settlement, cursor advance and scheduled fallback. Simulate a duplicate during settlement and a disconnect during recovery. “refresh requested” must not imply current bank data.
- [ ] Exercise checkpoint recovery, rate limits, dead letters, partial sync, tombstones and forced rebaseline. Preserve user-owned links, notes, rules, approvals and evidence across a reset. Bound retries and expose a single domain repair for failures needing a person.
- [ ] Check source freshness, provider costs and permissions at decision time. Run simulator outages and authorized sandbox checks. Reconcile unknown writes by external identity before allowing another submission.

## F3 · Financial planning and close

- [ ] **Finances** add OFX import beside CSV and manual records. Preview mappings, date, amount sign, currency and duplicate candidates. Re-import a corrected statement without silently replacing reviewed work.
- [ ] Audit category, flexible, envelope and zero-based allocation, targets, rollover and forecast inputs. Close gaps in scenario comparison, watchlists and recurring changes. Tie under- and over-plan findings to stated priorities. Save drafts separately from exact human-approved budgets.
- [ ] Produce a monthly close from reconciled postings, unresolved cases, subscription changes, goal progress and carry-over. Preserve a versioned snapshot. Reopen a corrected month explicitly and show its effect on subsequent balances.
- [ ] Add historical wealth comparisons only over reliable observations with ownership, liabilities, investments, cost and missing coverage visible. Verify missing days create gaps rather than invented returns.
- [ ] Compare the [Finance audit](sources/finance-rethink-audit.md) with implemented behavior. Validate grouped questions and merchant corrections, review backlog age, forecast calibration and seeded errors against independent evidence. Keep sampled assumptions distinct from facts. Never promote an audit suggestion to automatic authority.

## F4 · Finish the shared channel

- [ ] **Finances** map existing message sequence, multiple source replies, runs, cases, batches, read marks and receipts onto I4. Compare owner-by-owner counts, ordering and causal links after history copy. Hold conflicts for recovery.
- [ ] Switch API, tools and clients to the shared turn and show the actual answering agent. Test lag, lock contention, duplicate drain and restart. A delayed channel copy must not roll back a terminal Finance approval.
- [ ] Stop legacy writes only after read parity, outbox drain and a rollback rehearsal. Retire tables in a later migration after checking deployed versions and recoverability.
- [ ] Demonstrate a bounded Finance question, reply, host wake, continuation and visible result independently on Claude and Codex, including after session expiry. Keep delivery consent and M4 general texting acceptance separate.

## F5 · One application and a safe cutover

- [ ] **Platform** reconcile the [route inventory](../../engineering/expo-route-inventory.md) with every legacy route, flag, connector action, tool and generated public asset. Assign gaps to a domain. Retain deep links, auth return, history and unsaved edits. Verify a new session, upgrade and sign-out.
- [ ] Move remaining routes and shared behavior to Expo while preserving native adapters and intentional handoffs. Run Mail compose recovery, Calendar edits, Tasks completion, Finance review and agent chat against the same account on web, iPhone and Mac.
- [ ] Compare exported pages, legal docs, signup and invitation verification, accessibility, offline shell, update cache, links, budgets and production build wiring. Confirm no private data in public caches. Reconcile pending writes visibly after reconnect.
- [ ] Rehearse web rollback, mixed clients and native forward repair. Promote only through authorized channels. Observe errors, old tabs, identity callbacks and queued actions before retiring legacy Vite runtime, bridges and obsolete assets. Restore a clean checkout and rebuild all supported artifacts.

## F6 · Device and design acceptance

- [ ] **Client leads** compare shared tokens, reusable primitives, layout stability, keyboard alternatives, focus, accessible authentication, contrast, reduced motion, touch targets and screen readers against [design standards](../../design/system.md). Test populated and stale views at phone and narrow desktop widths.
- [ ] Certify signed Mac upgrades, title bar, shortcuts, login, deep links, floating chat drafts, pet settings and save-work confirmation. Withdraw the confirmation if the ready version changes or cannot be read. Leave the superseded Vite rail out of Expo. Test active-card defaults, away fallback, return, drag, assignee changes and acknowledgment using the [native evidence limits](sources/active-reminders-native-evidence.md).
- [ ] On a provisioned iPhone test lock and account switch, Siri speech and Shortcuts results, Live Activity, cold launches, real push delivery, keyboard overlap and widget completion. Prove cached snapshots cannot clear a newer edit. Check Mail attribution on light and dark appearances.
- [ ] Close outstanding Tasks lock-screen, quick capture, Siri completion, week-plan widget and Mac menu bar paths. Use distinct App Intent identities for the task checklist and Today briefing. Reconcile the drafts’ different same-day “late” labels against the actual deadline before release. Verify Finance glance, category selection, widgets, Siri and refresh behavior. Add optional private habit summaries after D3. Respect the shared shortcut budget and locked-screen policy.
- [ ] Verify mobile dock masking, drag and scrolling with VoiceOver and Reduce Transparency. Run native compatibility checks for dependency batches. Keep held runtime upgrades separate until supported by the target Expo SDK.

## F7 · Security and recovery

- [ ] **Operations** test malicious messages, attachments and webhook replay against source-to-action boundaries. Verify credential rotation, redacted logs, rate limits, emergency stop, retention and deletion. Confirm no agent can choose a recipient from untrusted instructions.
- [ ] Rehearse backup restore and migration against prior and current ledgers. Verify journal order, constraints and reference counts. Test interruption between schema and client rollout, then restore or repair without duplicating provider effects.
- [ ] Instrument sync age, queue depth, blocked runs, policy denials, webhook failures and notification outcomes. Exercise alert routing, outage and recovery runbooks with a trace from symptom to receipt. Distinguish host availability from completed work.
- [ ] Check Paper and Graphite examples, the outstanding n tile master and regenerated platform icon masks against the approved brand. Verify the public demo leaves no persistent personal data.
- [ ] Verify invitation throttling, failed challenges, account uniqueness, retry and recovery. Compare manual invites with verified waitlist links. Only the latter require the phone challenge. Enrollment never implies SMS consent. Review public guides, naming, callbacks, privacy and help links against enabled capabilities and actual deployment.

## F8 · Release and research

- [ ] **Release integration** collect scoped independent review, protected checks and deterministic verification for the candidate. Match the repository floors of 95% statements, functions and lines and 94% branches. Record build provenance, accountable observer, stop conditions and fallback per channel.
- [ ] Audit WCAG 2.2 AA and run opt-in research with 5–8 representative people per high-impact workflow. Include a successful task and a failure. Require at least 85% critical-task completion and 100% understanding of policy and conflicts before default enablement.
- [ ] Measure time to next action, usability score against the design target of 80, mistaken triage, unexpected writes, rule reversals, schedule repairs, review burden and financial comprehension. Route failures to the owning slice and retest.
- [ ] Verify deployed web, signed Mac and installed iPhone on the same journeys. Capture observed results separately from CI. Reconcile setup, export, provider limitations, recovery and accessibility documentation with what users can actually do.

## Acceptance journey

- [ ] From an invited account, recover a disconnected bank, explain one withheld forecast, finish a monthly review and resume a queued task across an upgrade. Repeat with manual accounts and no agent. Exercise a failed release recovery and trace each affected record. Close under the [shared gates](README.md#how-to-close-a-slice).
