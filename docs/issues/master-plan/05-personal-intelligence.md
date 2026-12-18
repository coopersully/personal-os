# 5. Personal intelligence

[Master plan](README.md) · [User Knowledge](../../product/user-knowledge.md) · [Architecture](../../architecture/0005-user-knowledge.md) · [Workspace agents](../../specs/workspace-agents.md) · [Controls](../../design/pages/agent-access.md)

**Job.** When a suggestion feels wrong, see why and correct it at the source. Ordinary use requires no memory management. The account keeps its knowledge, tools and receipts. External agents reason and schedule. Only the owning domain may authorize a change.

**Assume integrated.** Persistent memory, tags, full-text retrieval, conflicts, Dream review and usage records, host registry, coordinator ranking, workspace channels and editable Finance steps. Reviewing a memory does not mean it influenced an answer. The [shared Tasks agent](../pr-tasks-agent.md) supersedes the onboarding draft’s separate host.

## I1 · Authority people can inspect

- [ ] **Identity** inventory browser sessions, devices, OAuth grants and tokens. Show exact scopes, source coverage, expiry, rotation, last use and revoke. Support one-device sign-out, logout everywhere and removal of memory access without losing unrelated access.
- [ ] **Platform** implement authoritative filters for provider, account, mailbox, calendar, financial account, tracker and time range where applicable. Apply before search, pagination, count, export, cache and mutation. Disable unsupported choices with a reason. Keep finer per-host record disclosure deferred.
- [ ] Separate reading settings, changing notifications, workspace configuration, managing rules and consequential policy changes. Never let a connection expand itself. Enforce audience, expiry, incremental consent and revocation across API, MCP and pending jobs.
- [ ] Reproduce allow, preview, approve individually or by batch, rule-authorized and blocked outcomes from a redacted decision record. Capture actor, policy, scope, source and before/after revisions, expiry, correlation ID and recovery. Test an expired approval and emergency stop during a queued write.
- [ ] Give the person one place to inspect consent, preview privacy, sensitive categories, retention, export and deletion. Keep workspace-specific controls in their owning editor. Verify erasure through search indexes, cached results and derived material without destroying required audit integrity.

## I2 · Explain and correct context

- [ ] **Knowledge** return the minimum context for setup, maintenance, advice and review. Include evidence revisions, freshness, sensitivity and a safe reason for omitted or uncertain context. Do not reveal the existence of excluded personal data.
- [ ] Add rebuildable semantic retrieval alongside text and tags. Filter to eligible owner and purpose before ranking. Evaluate paraphrases against exact-name collisions and contradictory records. Fall back to text when indexing is delayed. A similarity match alone cannot establish a fact.
- [ ] Link the actual revisions used to the affected suggestion. “why this time?” opens the preference and source. “only on weekdays” proposes a correction with a preview of affected future advice. Keep stale reports distinct from current evidence.
- [ ] Keep proposed, confirmed, disputed, expired and superseded knowledge distinct. Reuse the person's correction across authorized hosts. Require independent evidence for reinforcement. Follow the newer knowledge contract on promotion. Never infer permission or silently activate a rule.
- [ ] Test exposure versus use, retries after credential rotation, contradictory records, a private derivative of public material and a deletion during retrieval. Rebuilding an index must not resurrect deleted material.

## I3 · One registration and instruction path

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
- [ ] Require a dedicated versioned rule preview with sources, matches, exclusions, conflicts, authority, consequences and rollback. Allow deselection within a batch. Drift invalidates acceptance. Setup completion and review bypass never activate a rule.
- [ ] Run the [four standalone journeys](standalone.md#prove-the-switch) with each integration disconnected and again with read-only grants. Verify no hidden send, invitation, task completion or financial change.
- [ ] Audit UI and API/MCP parity for decisions, corrections, maintenance, settings, channels, recovery and activity. Document human-only effects. Confirm every list can reach its last item without a misleading empty result.
- [ ] Rehearse [external host operation](../../product/automation-hosts.md) separately for each supported platform. Record original invocation, missed schedule, restart, expired credentials, response latency, cost and next observed check-in. Keep unsupported hosts unadvertised.

## Acceptance journey

- [ ] Ask one host to plan with a weekday preference, correct it on a second device, then ask another host. Inspect the new reason, revoke the source and repeat against a cached answer. Neither a fact nor a side effect escapes the new scope.
- [ ] Re-run with no host. The person can still find, correct, export and delete their records. Attach denial and recovery evidence under the [shared gates](README.md#how-to-close-a-slice).
