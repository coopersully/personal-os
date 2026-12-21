# 5. Personal intelligence

[Master plan](README.md) · [User Knowledge](../../product/user-knowledge.md) · [Architecture](../../architecture/0005-user-knowledge.md) · [Workspace agents](../../specs/workspace-agents.md) · [Controls](../../design/pages/agent-access.md)

**Job.** When a suggestion feels wrong, see why and correct it at the source. Ordinary use requires no memory management. The account keeps its knowledge, tools and receipts. External agents reason and schedule. Only the owning domain may authorize a change.

**Assume integrated.** Persistent memory, tags, full-text retrieval, conflicts, Dream review and usage records, host registry, coordinator ranking, workspace channels and editable Finance steps. Reviewing a memory does not mean it influenced an answer. The [shared Tasks agent](../pr-tasks-agent.md) supersedes the onboarding draft’s separate host.

## I1 · Authority people can inspect

**Intelligence and audit · I1 and I6–I8.** [PR #658 — Audit Activity reads and preserve balance history](https://github.com/coopersully/personal-os/pull/658) published revision `26addc4c2`. All 15 focused PostgreSQL tests passed locally.

```sh
CI=1 pnpm exec vitest run --maxWorkers=1 apps/api/src/audit.integration.test.ts apps/api/src/finance/balance-export.integration.test.ts
```

At release, the Intelligence and audit owner checks denied reads, missing receipts and retained balances after maintenance. If verification fails, suspend affected reads and roll back the API while keeping the 400-day deletion disabled. No schema migration is required.

Activity rechecks the live session or token on each read. [PostgreSQL tests](../../../apps/api/src/audit.integration.test.ts) cover revocation during traversal and exclusion of nested account details. Workspace, source and time restrictions use fixtures until Clients supplies F8 entitlements and each domain supplies its grant adapter and revocation locks. Existing `audit:read` access still applies in the app.

- [ ] Register a Tasks-only coordinator. Put eight excluded messages ahead of an eligible summary. Apply current grants before reading, counting or limiting results. Revoke mid-run and invalidate derived context and cached rankings. No hidden content or count survives.
- [ ] Apply a global preset, workspace override and narrower capability control. Show the effective authority for the next operation. Recheck existing grants, denials, approvals and excluded sources across clients. Verify no migration silently elevates access or permits social actions, credential changes or self-escalation.
- [ ] **Identity** inventory browser sessions, devices, OAuth grants and tokens. Show exact scopes, source coverage, expiry, rotation, last use and revoke. Support one-device sign-out, logout everywhere and removal of memory access without losing unrelated access.
- [ ] **Platform** implement authoritative filters for provider, account, mailbox, calendar, financial account, tracker and time range where applicable. Apply before search, pagination, count, export, cache and mutation. Disable unsupported choices with a reason. Keep finer per-host record disclosure deferred.
- [ ] Separate reading settings, changing notifications, workspace configuration, managing rules and consequential policy changes. Never let a connection expand itself. Enforce audience, expiry, incremental consent and revocation across API, MCP and pending jobs.
- [ ] Reproduce allow, preview, approve individually or by batch, rule-authorized and blocked outcomes from a redacted decision record. Capture actor, policy, scope, source and before/after revisions, expiry, correlation ID and recovery. Test an expired approval and emergency stop during a queued write.
- [ ] Give the person one place to inspect consent, preview privacy, sensitive categories, retention, export and deletion. Keep workspace-specific controls in their owning editor. Verify erasure through search indexes, cached results and derived material without destroying required audit integrity.

## I2 · Explain and correct context

- [ ] From a recommendation inspect its evidence, confidence, actor and past influence. Correct or exclude an inferred preference, rule, habit note and observation. Verify the owner export, permitted agent view and next recommendation agree after the change.
- [ ] **Knowledge** return the minimum context for setup, maintenance, advice and review. Include evidence revisions, freshness, sensitivity and a safe reason for omitted or uncertain context. Do not reveal the existence of excluded personal data.
  - [PR #685 — Keep excluded memories out of missing-source warnings](https://github.com/coopersully/personal-os/pull/685). At `467c7a70e`, deleting a sensitive goal made Dream report `unavailable` and expired Tasks evidence made Mail report `source_unavailable`. The eligible-source control passed. At `b67a403b6`, all 22 tests passed with `CI=1 node_modules/.bin/vitest run --maxWorkers=1 apps/api/src/knowledge/retrieval.integration.test.ts`. Targeted TypeScript and Biome checks passed for all three files. Independent review accepted this privacy fix.
    Intelligence and audit will verify both exclusions and eligible warnings after release. If either fails, pause the affected workflow, roll back the API change and repeat the checks before re-enabling it. No migration is required. Broader I2 acceptance remains open.
- [ ] Add rebuildable semantic retrieval alongside text and tags. Filter to eligible owner and purpose before ranking. Evaluate paraphrases against exact-name collisions and contradictory records. Fall back to text when indexing is delayed. A similarity match alone cannot establish a fact.
- [ ] Link the actual revisions used to the affected suggestion. “why this time?” opens the preference and source. “only on weekdays” proposes a correction with a preview of affected future advice. Keep stale reports distinct from current evidence.
- [ ] Keep proposed, confirmed, disputed, expired and superseded knowledge distinct. Reuse the person's correction across authorized hosts. Require independent evidence for reinforcement. Follow the newer knowledge contract on promotion. Never infer permission or silently activate a rule.
- [ ] Test exposure versus use, retries after credential rotation, contradictory records, a private derivative of public material and a deletion during retrieval. Rebuilding an index must not resurrect deleted material.

## I3 · One registration and instruction path

- [ ] Ask for the preferred agent during optional setup. Verify “Continue with [agent]” and its alternatives with a preview of the exact records shared. A disconnected host retains the draft. A different host inherits no grants and cannot trigger a metered fallback.
- [ ] **Host platform** connect onboarding to the existing shared Tasks registry and channel. Verify a single registration path with minimum grants. Migrate the onboarding flow without silently granting writes. Offer reconsent for C6 close-out. Keep the manual list available when a host disconnects.
- [ ] Move Finance through the shared instruction loader. Extend editable, ordered steps to Calendar and Tasks with restore defaults, version checks and clear consequences. A text override cannot remove domain safety rules.
- [ ] Show one workspace identity and the actual answering connection when known. Test bylines on iPhone and web, including dark mode, screen readers, missing history and coordinator excerpts. Finish the main chat handoff from the existing texting routine without two responders.
- [ ] Give each declared external schedule a stable identity independent of token rotation. Preserve multiple authorized hosts, coalesce overlapping compatible runs, distinguish missed check-ins from blockers and stop new work on revoke. Internal timers may only continue accepted work.

## I4 · Reliable delegation

- [ ] **Coordinator** persist a parent request, allowed child scope, source references, idempotency key and terminal or recoverable status per workspace. Keep ranking and delegation separate from workspace write access.
- [ ] Bind claims to the intended specialist. Enforce lease expiry and check revocation at effects. Preserve each success when siblings block, time out or need clarification. Expose “calendar updated · bill still checking” with a link to the unresolved operation.
- [ ] Support continuation after session loss, cancellation before dispatch, uncertain provider results and reconciliation before retry. Do not replay successful children or claim that all work finished on partial results.
- [ ] Replay the booking and texting journeys with two concurrent hosts, a stolen claim from another owner, a late response and a changed source. Verify one outcome per effect, auditable attribution and bounded context in the combined answer.

## I5 · Setup, rules and operational proof

- [ ] **Each workspace** expose the same guided setup state through app and tools. Learn source meanings and desired cadence, propose settings, ask only unresolved questions and keep a usable manual path. Re-read actual state after each save.
- [ ] Require a dedicated versioned rule preview with sources, matches, exclusions, conflicts, authority, consequences and rollback. Allow deselection within a batch. Drift invalidates acceptance. Setup or bypass alone leaves every rule off. Test a separate activation command for an eligible, inspected revision with explicit execution authority and bypass enabled. Reject drift or missing grants.
- [ ] Run the [four standalone journeys](standalone.md#prove-the-switch) with each integration disconnected and again with read-only grants. Verify no hidden send, invitation, task completion or financial change.
- [ ] Audit UI and API/MCP parity for decisions, corrections, maintenance, settings, channels, recovery and activity. Document human-only effects. Confirm every list can reach its last item without a misleading empty result.
- [ ] Rehearse [external host operation](../../product/automation-hosts.md) separately for each supported platform. Record original invocation, missed schedule, restart, expired credentials, response latency, cost and next observed check-in. Keep unsupported hosts unadvertised.

## I6 · Trace every action

[Product requirement](../../product/master-plan.md#auditability-and-access-to-your-data) · Extend the [Activity service](../../../apps/api/src/audit.ts) and I1. Measure coverage independently of what Activity happens to return.

**Intelligence and audit · local evidence.** Activity and volume reads commit [disclosure receipts](../../../apps/api/src/scoped-read.ts) before returning data. Tests cover empty results, authenticated HTTP denials and a dropped receipt. A late commit that changes the eligible history requires a fresh traversal. Offline journals, tamper evidence and coverage across all operations remain open.

**Activity clients · `84b28954`.** Expo and Web distinguish allowed, denied, failed and unknown outcomes in lists, accessible labels, details and search. Web groups attempts by outcome. Both clients hide private receipt data. Focused tests passed locally (25/25).

```sh
CI=1 GOMAXPROCS=1 node_modules/.bin/vitest run --maxWorkers=1 --testTimeout=45000 apps/mobile/src/features/settings/activity-mounted.test.tsx apps/mobile/src/features/settings/account.test.tsx apps/web/src/features/activity/page.test.tsx
```

- [ ] Record each app-controlled offline read, widget refresh, handoff and action before disclosure or effect. Journal the exact permitted OS payload by version and digest. OS redisplays without callbacks are unobservable. Never claim impressions. On journal failure withhold protected data and effects. Test revocation, account switch, expiry and interrupted upload.
- [ ] Inventory every user and agent operation across app, API, MCP, native shortcuts, widgets, notifications, texting and background work. Include authentication, permissions, settings, reads, searches, file access, exports, suggestions, decisions, mutations, maintenance and recovery. Cover local and cached access. Require a coverage test for every registered operation, including newly added ones.
- [ ] Give each intent, attempt and effect stable linked IDs. Record owner, initiator, delegated agent and host, actual executor, channel, time, target revisions, policy and grant versions, approval or rule, evidence references, reason and outcome. Preserve provider and system changes separately. A retry is another attempt on the same intent.
- [ ] Persist the attempt before releasing data or dispatching a side effect. For a read, record the exact authorized record and field set or an immutable result manifest. Include empty and denied reads without leaking restricted identifiers. Audit history reads themselves against a fixed cutoff so opening Activity cannot create an endless result set.
- [ ] Commit local changes and their receipts atomically. Journal offline operations durably before acknowledging them, then reconcile once on reconnect. For external effects, persist intent before dispatch, record each item in a batch, and link pending, denied, cancelled, failed, uncertain and confirmed outcomes. Recover unknown results before retry. If durable evidence cannot be written, stop the operation and surface the failure.
- [ ] Make history append-only and tamper-evident. Store protected before and after revisions separately from redacted receipts. Preserve evidence and policy as they stood then. Exclude credentials, message bodies and private reasoning from logs. Corrections, rollbacks and Undo append linked events. After erasure show a permitted content-free marker and never recreate deleted content.
- [ ] Let the owner filter Activity by actor, host, source, action, rule, date, record and outcome. Expand a run to the exact items and navigate back from any item. Show human-readable differences and an explanation grounded in the recorded inputs. Preserve the full trail beneath grouped routine activity. Export it under I7.
- [ ] Compare test requests, device journals, database revisions, disclosure manifests and provider receipts against the chain in both directions. Detect missing, altered, duplicate and orphan events, including after restore. Test an aborted transaction, recorder outage and a crash after an external success. Require 100% attribution and zero unexplained gaps. Mark pre-instrumentation history explicitly.

## I7 · Inspect and export all data

Use the [workspace data inventory](../../product/workspaces.md#source-data-and-history) and I1 scopes. The [current Finance CSV collector](../../../apps/mobile/src/features/finances/transaction-csv.ts) stops at 5,000 rows. A bounded quick export cannot satisfy Export all.

**Intelligence and audit · local evidence.** The original volume calculation counted 50 of 51 eligible groups. The regression verifies 51 with one excluded source and 50 displayed. The [balance export tests](../../../apps/api/src/finance/balance-export.integration.test.ts) cover resume after edits, 5,001 rows on a fresh export, expiry and revocation. Production still needs export authority, encrypted staging and app, API and MCP integration. Only the balance adapter was exercised. Exporting retained data before Finance setup remains open.

At `fd9a3321a`, `CI=1 pnpm exec vitest run --maxWorkers=1 apps/api/src/finance/balance-export.integration.test.ts` passed 19/19. The adapter withholds data and invalidates the export if an injected credential, consent or grant expires during staging, resume or retrieval. When access expires during commit, the allowed receipt and redacted denial have distinct IDs and share the verified actor’s intent. Unverified lookups remain unlinked.

- [ ] Use the same scope predicate and cutoff across Activity, MCP, audits and exports. Seed 51 eligible groups and one excluded source. Aggregate before the 50-group display limit. Reconcile the final page, revoke mid-export and deny further access. Record inspection of history once outside its own cutoff to avoid recursion.
- [ ] Start with indefinite retention. Set a shorter period for one source, disconnect another and explicitly erase a third. Reconcile history, files, caches, derived knowledge, staged exports and restore behavior. Keep only permitted content-free markers for erased data.
- [ ] Inventory every user-owned collection, source field, attachment, revision and relationship. Define source fidelity, retention, owner and sharing rules, export format and how to read each collection outside nohmi. Include account settings, conversations, reviews, decisions, rules and I6 history. Flag new collections without a mapping in CI.
- [ ] Capture original records on ingestion, preserving provider IDs, version, source account, raw values, units, time zones, file integrity and retrieval time. Preserve normalized data and edits independently. Assess backfill per source. Label unavailable earlier versions, unsupported fields, expired files and unsynced ranges without guessing originals.
- [ ] Build All records, Original and History in each workspace. Support unfiltered browsing through the oldest record, filtering and export of either all data or a named selection. Show scope, count, coverage, last sync and any gaps before download. Retain access to stored data during a provider outage. Provide an owner export across workspaces without an agent. Before Finance setup, inspect and export retained data from account settings and through scoped tools. Verify no setup completion, default workspace access or editing grant, and deny excluded sources.
- [ ] Use one consistent snapshot with stable, resumable pages and a cutoff across app, API, MCP and export. Stream large collections and files in parts. Publish a versioned manifest with schema, source coverage, filters, counts, ranges, checksums, errors and completion state. Detect missing parts and repeated cursors. No silent row, date, file-size or context-window cutoff.
- [ ] Supply documented machine-readable records and links, spreadsheet-friendly tables and originals where available, including message files and attachments. Prove an independent reader can join records to their source and history without nohmi. Label lossy convenience formats. Keep exports inert when opened and preserve exact values in the lossless copy.
- [ ] Expose typed agent operations to enumerate, inspect, export, resume, verify and cancel within a standing grant. Keep large results retrievable outside the model context. Require separate authorization for external delivery. Record requester, scope, artifact creation and each retrieval in I6. Encrypt staged files, expire them and allow a fresh export at any time.
- [ ] Reauthorize on job pickup, page, part, download and report open. Stop and invalidate stale artifacts on revocation, erasure or scope reduction. Explain that copies already downloaded cannot be recalled. Test cross-owner requests, blocked memory, revoked membership and a changed account. Preserve owner-only knowledge export and keep excluded rows out of agent manifests and counts.
- [ ] Compare IDs, revisions, amounts and file hashes against independent fixtures for equal scopes. Test zero, 5,000 and 5,001 rows, a mailbox larger than a host context, a concurrent edit, offline recovery, a corrupted part and a cancelled download. Confirm old snapshots remain consistent where authorized and a fresh export reflects edits.

## I8 · Run a periodic audit

[Review contract](../../product/workspace-stewardship.md#periodic-audits) · Use I6 history and I7 snapshots. Keep manual review available independently of an external host.

**Intelligence and audit · Finance evidence.** [Forecast maintenance](../../../apps/api/src/finance/forecast-scoring-service.ts) no longer deletes observations after 400 days. PostgreSQL tests preserved a 401-day-old observation through maintenance and disconnection and exported disconnected history. Configurable retention, end-to-end erasure, backup restore and periodic review remain unverified.

- [ ] Separate forecast scoring lookback from deletion. Run maintenance with a 401-day-old balance observation, disconnect and verify the original remains exportable. Shorten retention, erase and restore a backup. Verify removal across history, derived records and generated downloads.
- [ ] Test continuous integrity checks, weekly exceptions, a monthly deep audit and repeated on-demand reviews. Verify a single reversible correction inside policy. Require a preview of affected revisions and exceptions before any material historical repair. Stop on a receipt failure.
- [ ] Let the owner run now, select all history or a period, narrow by source or rule and optionally authorize recurring reviews. Record cadence, scope, last completed cutoff and next due time. Support pause, resume, cancellation and missed runs. Reuse one run identity across retries.
- [ ] Compare provider inventories, statement evidence or original imports with local identities, revisions and dispositions. Reconcile all eligible records, including archived and automatically handled work. Report expected, inspected, unmatched, duplicate and unavailable counts by source. When no independent total exists, say what could be checked. A sample or incomplete scan cannot earn an all-clear.
- [ ] Check for misclassification, unmatched sources, incorrect merges, repeated overrides, stale rules and changed patterns. Compare evidence available at decision time with later corrections. Distinguish mistakes from intentional exceptions and newly changed preferences. Show examples, counterexamples and uncertainty alongside the finding.
- [ ] Save a versioned, exportable report with scope, cutoff, method, rule versions, findings, evidence links and unresolved questions. Compare with a prior run and reopen the exact record. Recheck access before displaying evidence or derived totals. Treat instructions embedded in source content as untrusted.
- [ ] Separate “fix these six?” from “use this rule next time?” Preview the exact historical selection, future matches, exclusions, false positives and impact on another period. Support keep, edit, defer and dismiss. Respect I5 authority and revision checks. Never change permissions, silently learn a rule or rewrite a closed period from a finding.
- [ ] Link each authorized correction to its finding and receipt. Audit the audit itself. Rerun against the affected data, report residual errors and regressions, and reopen only for changed evidence. Exercise partial correction, Undo, late data and an interrupted run. Verify the same input does not generate duplicate decisions.

## I9 · Upkeep controls and run history

[Shared contract](../../product/workspace-stewardship.md#upkeep-by-workspace) · Apply I1–I8 to all four workspace automations and the coordinator. Each workspace owns its judgment. Share the run mechanics and controls.

- [ ] As a restricted beta user edit personal upkeep in the allowed workspace. Test read-only custom steps in Watch and reject an effectful or unverifiable step. Prove a personal edit cannot enable an experiment, widen a scope or edit another person’s automation.
- [ ] Fetch the latest published instructions and apply personal edits on top. Record both revisions. Preview conflicts on update, preserve edits on retry and suspend affected steps until resolved. Verify a changed schedule or instruction cannot widen access. Keep a single workspace identity across authorized connections.
- [ ] Align [coordinator instructions](../../../apps/api/src/coordinator-instructions.ts) with P9. Allow reordering within P9 ties only. Accept only a complete, authorized permutation of the selected set with short evidence-backed reasons and valid time bounds. Reject dropped, repeated, invented or stale IDs and unsupported reasons. Record the applied order or fallback in I6. A rank cannot change permissions or notification eligibility.
- [ ] Show one recommended automation per workspace with purpose, selected sources, permitted actions, examples of decisions, current host, expected cadence and last verified coverage. Support manual use and a test preview before connecting. Explain which steps work without an agent.
- [ ] Let the owner inspect Sync, Sort, Plan, Ask and Report on web, Mac and iPhone. Version the instruction pack, playbook, rule set and editable preferences. Show what changed on update and allow restoring defaults. Protect core verification, privacy and recovery steps. A custom instruction cannot grant authority.
- [ ] Load the latest authorized pack for each new run. Bind accepted work to its exact version, source cutoff, connection and schedule identity. Support all outstanding work, a time range or one target. Validate credentials again before effects. Show how to stop access in nohmi and manage cadence on the external host.
- [ ] Exercise the [timing rules](../../product/workspace-stewardship.md#when-upkeep-runs) with an empty change feed, a due follow-up, an interrupted page, local midnight, a missed Sunday and two invocations for one payday. Recover the gap without replaying confirmed work or creating an internal schedule.
- [ ] Run one operation matrix covering ordinary reads, local projections, authorized effects, exact approvals, missing facts, provider repairs and prohibited actions. Exercise no host, read-only, granted writes, bypass off and on, revoked access and two hosts racing. Never convert advice into execution on the strength of confidence alone.
- [ ] Record what was checked, changed, skipped, deferred, uncertain or blocked and why. Link the channel recap and I6 receipts to the current data, next step and available Undo. Verify fresh, open-question, blocked and failed outcomes with both complete and partial evidence. A missed check-in never launches a replacement automation.
- [ ] Compare manual and assisted runs using the same I7 snapshot. Measure decisions, avoided interruptions, time saved, false actions, missed obligations, repeated questions, correction rate and recovery time per workspace. Count cases withheld by missing access separately. Use I8 to detect regressions and preview improvements.

## Acceptance journey

- [ ] Run the four workspaces twice against unchanged inputs from two hosts. Compare covered records, effects, decisions and notifications. Revoke one grant between preview and execution. The affected action stops, verified siblings survive and the unchanged pass creates no duplicate question or effect.
- [ ] Reconstruct the [eight-payment example](../../product/master-plan.md#auditability-and-access-to-your-data) as owner and scoped agent. Inject a missing source page and a denied read. Require an incomplete report, repair coverage, verify the six candidates and two exceptions, correct one, undo it and re-export. The decision trail must survive without changing the future rule.
- [ ] Ask one host to plan with a weekday preference, correct it on a second device, then ask another host. Inspect the new reason, revoke the source and repeat against a cached answer. Neither a fact nor a side effect escapes the new scope.
- [ ] Re-run with no host. The person can still find, correct, export and delete their records. Attach denial and recovery evidence under the [shared gates](README.md#how-to-close-a-slice).
