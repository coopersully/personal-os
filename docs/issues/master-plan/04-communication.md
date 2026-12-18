# 4. Communication

[Master plan](README.md) · [Mail](../../design/pages/mail.md) · [Texting](../../product/texting-operations.md) · [Inbox architecture](../../architecture/0006-texting-inbox.md) · [Reviews](../../design/pages/reviews.md)

**Job.** Handle the one message that needs a response, on the channel at hand, without receiving it again elsewhere. Silence is normal when nothing needs a decision. An unanswered question stays in its workspace even when alerts are muted.

**Assume integrated.** Keep current Mail screening, rules, snooze, drafting, channel attribution, chat transport, bounded Finance SMS and Calendar intake. A shared channel alone cannot interpret a general text or authorize an external action.

## M1 · Complete Mail triage

- [ ] Fetch an invoice beyond the initial 100 Gmail threads and another beyond the latest 25 IMAP or iCloud messages per folder. Interrupt backfill, reconnect and resume. Reconcile IDs and attachment bytes through search, scoped reads, follow-ups and export. Mark gaps until coverage is proven.
- [ ] Verify live Fastmail and Yahoo sync, reconnect and production Mail push. Prioritize Gmail, iCloud and generic IMAP. Outlook and Microsoft Entra registration are deferred and excluded from release acceptance.
- [ ] Run [I6–I8](05-personal-intelligence.md#i6--trace-every-action) across two accounts including Sent, archived, spam and unlabelled messages. Compare provider message IDs, original headers, bodies and attachment bytes with the export and scoped agent reads. Count a message with two labels once. Detect a skipped page and a request incorrectly filed as a receipt, then trace the rule and reverse the filing without resending anything.
- [ ] With upkeep off, find a receipt across two inboxes, inspect the attachment, reply from the receiving account and file the thread. Verify keyboard and phone flows preserve sender identity, search position and provider state. Count every avoidable trip to a provider app.

- [ ] **Mail** publish a per-account matrix for read, archive, labels, move, star, spam reversal, snooze, unsubscribe, attachments, drafts and send. Request incremental scopes only for selected actions. Keep provider filter creation separate from local rules.
- [ ] Finish saved smart views by sender, account, date, attachment, message intent and reply state. Support keyboard triage and a bounded batch with “done for now”. Preserve selection and account identity across partial sync and result paging.
- [ ] Add provider-supported spam and unsubscribe previews. Verify the actual provider action or supported list mechanism, never follow arbitrary body links. Explain scope and irreversible consequences. A list named “unsubscribe” has no external effect.
- [ ] Show exact recipients and sending account before human-confirmed send, reply or forward. Reconcile uncertain delivery before retry. Report per-message outcomes in bulk and offer Undo only for reversible changes. Keep permanent deletion separate.
- [ ] Offer reviewed fields and a versioned source link to the owning workspace for a task, reminder, invite proposal or receipt lead. Tasks, Calendar and Finances own those writes through C6, P3 or F1. Keep correspondence follow-ups in Mail. A changed message invalidates the preview.
- [ ] Extend rules with bounded examples and non-matches, start date, precedence, conflicts, dry run, revocation and rollback review through I5. Test mixed accounts, a malicious attachment, a provider expiring during batch work and changed source membership.

## M2 · One interruption policy

- [ ] Extend notification resolution beyond Finance. Hold Mail, Finance and a repair overnight, revoke repair access and restart dispatch. Deliver one Reviews alert for the two remaining items with exact reply bindings and no hidden count. Preserve the separate morning prompt exception.
- [ ] Set one interruption preference, override it for a workspace and add an individual exception. Preview which applies and why. Verify removal restores inheritance and a more permissive setting cannot bypass privacy, consent or delivery limits.
- [ ] Schedule the enabled morning briefing inside quiet hours in the local zone. Verify one daily alert even on a clear day, no extra chart prompt, no bundled unrelated alert and silence when switched off or denied. Repeat across a clock change.
- [ ] For one decision shown in chat, a chart and the inbox, verify one eligible alert and one resolution. Inject a rank change, a materially earlier deadline, quiet hours, deferral and resolution elsewhere. Recheck relevance at send time. Do not repeat an alert just for a new position or send a second morning ritual prompt.
- [ ] **Messaging** accept a typed intent from each workspace with stable work ID, required action, consequence, urgency, privacy limit, expiry and deep link. Track channel attempts separately. Suppress repeats when only wording or confidence changes.
- [ ] Combine global policy, explicit workspace overrides, local zone, consent and channel capabilities. Channels may narrow eligibility or detail. A locked phone defaults to counts. Keep push, in-app, email and SMS delivery receipts independent of work completion.
- [ ] Default proactive silence to 10 pm–8 am locally. Support custom hours and “any time”. Default repeat eligibility to seven days with custom and never options. Recheck unresolved state, ownership and consequence before releasing held work. Direct replies bypass proactive delay.
- [ ] Consolidate eligible items into one alert across workspaces. Route C6 assignment and join notifications and P5 ritual prompts through the same policy. Test zone changes, two hosts rediscovering one item, a changed consequence and resolution from another device.

## M3 · One decision inbox

[Routing and examples](../../product/workspace-stewardship.md#one-inbox-across-four-workspaces) · Integrate M8, C9, D6, P8 and F12.

- [ ] Advance the decision revision on every transition, including Undo. Require the expected revision for answers and deferrals. Accept on iPhone, undo on Mac and replay the offline answer. The reopened choice survives without a second move.
- [ ] Route a reversible proposal, a missing fact, a repair and a direct task through Needs you. Only the proposal increments the decision count. At day 14 retire an unanswered Question with the visible assumption or “unknown”. Reopen on correction or material evidence. Verify expiry never approves, posts, sends or unblocks dependent work.
- [ ] Classify each outcome as handled, waiting, needs a choice, requires an explicit workflow or belongs in a report. Bind one stable owner and choice ID to the evidence. A shared message can yield distinct outcomes, never duplicate cards for the same choice.
- [ ] Pass consequences and blockers through M9 to P9 for ordering. Verify Today’s five-need display limit preserves the full Reviews queue. Test a sixth item, a bounded Finance batch, deterministic ordering without a coordinator and an empty queue with a stale source.
- [ ] Show recommendation, reason, consequence and source before acceptance. Support No, Edit and Later where meaningful. Preview recipients and outward effects separately. Preserve nonbinary provider replies. Deduplicate related questions without combining distinct decisions or approval scopes.
- [ ] Recheck owner, access, proposal version, source and outcome on answer. Reflect pending, confirmed, failed and superseded states across every surface. A stale tap changes nothing. Clear pending alerts on resolution. Test Undo after a later edit, two simultaneous answers and a materially changed consequence.

- [ ] Replay a mixed day with ordinary receipts, one missing invoice and a changed recurring bill. Apply only approved rules. Surface the two exceptions once each with evidence, a proposed answer and an edit path. Resolve one from its workspace and confirm the inbox and notification queue update without another prompt.

- [ ] **Reviews** bring the outstanding choices into one authenticated decision inbox with exact links back to domain decisions. Keep existing scoped views. Preserve filters, source health, stable pagination and focus. Never expose excluded counts or revert to an unrelated account screen.
- [ ] Use the shared decision card for eligible Mail, Tasks, Calendar, chat and Finance reviews. Show target, reason and effect. “show later” defers presentation only. Continue after confirmed resolution. Provide buttons and keyboard actions alongside gestures.
- [ ] Keep recovery steps visible until resolved by the domain. Distinguish waiting for a provider from needing the person. Test an expired proposal, denied source, stale offline card, revoked session and a deep link after sign-in.

## M4 · General texting

- [ ] Persist one inbound classification per claim before legacy Finance, general routing or recovery. Bind exact answers to owner, consent epoch, outbound message and item revision. With enrollment on and off, try “Schedule lunch tomorrow” against a free-text Finance question and “yes” against two questions. Route a real request only with authority via I4. Ambiguity yields one clarification and no mutation.
- [ ] Verify the coordinator’s in-app channel before phone setup, after SMS revocation and with a scheduled-only host. Keep workspace replies attributed to their specialist. A handoff must preserve context boundaries and produce one receipt even after redelivery.
- [ ] **Messaging** persist inbound identity before acknowledging delivery. Verify sender binding and consent, handle stop requests, claim once and enqueue promptly. Add catch-up for missed messages, abandoned claims and uncertain sends. External schedules remain a fallback.
- [ ] Classify an exact answer, new request or ambiguity. Bind each numbered reply to one outbound message, item and proposal revision. Accept unnumbered answers only for a single unambiguous question. Ask “which appointment?” before acting on multiple matches.
- [ ] Route scoped child requests via I4. “move my errand and check the bill” should yield one reply that distinguishes a confirmed move from a pending lookup. Retry the failed child only. Keep in-app replies working without SMS enrollment.
- [ ] Compose up to three numbered questions, one unified Reviews link for multiple items and an exact item link only when needed for a single question. Use the current local date at send time. Never put sensitive values or authority in URLs.
- [ ] Restrict SMS approvals to supported reversible, unexpired proposals. Enforce current owner policy server-side. Test a forwarded answer, renumbered batch, revoked grant, opt-out during dispatch, duplicate webhook and crash after provider submission. Reconcile before resending.

## M5 · Finish a reply

[Mail comparisons](standalone.md#mail) · Build on M1 and the [draft contract](../../design/pages/mail.md).

- [ ] Freeze account, verified alias revision, parent message, expanded recipients, content and attachment hashes at confirmation. Receive new mail, revoke the alias and race cancellation with pickup. Dispatch only the confirmed version if still authorized. Otherwise hold for review. Never substitute another parent or sender.
- [ ] Map each connected account to verified sending addresses, reply-to behavior and signature. Default to the receiving identity where supported. Show From before typing and after restore. If an alias disappeared, keep the draft and require a new choice.
- [ ] Add Reply all with editable recipient chips and expandable Cc and Bcc. Deduplicate the person’s aliases, flag unexpected external recipients and show the expanded envelope before confirmation. Never quote blind recipients or expose them to another addressee.
- [ ] Preserve simple emphasis, links, lists, quotes and a plain-text alternative in a versioned draft. Sanitize paste, support keyboard formatting and preview any loss before conversion. Keep plain text fully usable.
- [ ] Let a person pick, drop, preview, replace or remove a file. Bind bytes, filename, type, size, owner and upload completion to the exact draft revision. Enforce provider limits, recover partial uploads and expire abandoned objects. Never silently substitute a public link.
- [ ] Round-trip the same draft between phone and desktop, through MIME delivery to a controlled mailbox and the Sent copy. Verify byte equality, recipient privacy and readable fallback. Gate each control by end-to-end provider support. Block send on a changed file, stale grant or unfinished upload.

### M5 confirmation contract checkpoint

- **Owner and scope:** Mail confirmation worker, branch `cooper/plan-mail-confirm-2b13a`; isolated `apps/api/src/mail/delivery-confirmation.ts` and fixtures. This is a published draft of a simulated adapter contract, not a connected compose or send feature. M5 acceptance remains open.
- **Implemented:** human confirmation freezes owner/account, verified alias and authority revisions, exact original parent, expanded To/Cc/Bcc, plain/HTML content, completed file ownership/metadata/byte hashes and server hold/expiry. Ordered hash tuples survive JSONB property reordering and exclude extra identity properties. Pickup checks stored integrity and freshly fenced evidence; changed, revoked, unknown or unsupported inputs are held. New inbound messages never select a replacement parent.
- **Evidence:** `pnpm exec vitest run apps/api/src/mail/delivery-confirmation.test.ts --maxWorkers=1` passed 21 tests on the source-equivalent pre-rebase candidate. Fixtures cover changed body/Bcc/bytes/upload/owner/account/alias/grant/parent, revoked/unknown identity, corrupted storage, key reordering, cancellation/pickup ordering and receipt claim fencing. Rebase onto merged plan `6455c5361` changed no module or fixture bytes. Scoped Biome and diff review are recorded at handoff; no new test run is claimed.
- **Review repair verification:** the focused confirmation fixture suite now passes 30 tests with one worker, including tampered stored draft identity on cancellation, mutated confirmation identity, altered/invalid schedule metadata, explicit unsupported confirmation/pickup and the existing JSONB/race/receipt probes. Scoped Biome and diff checks pass; simulated-only integration limits remain unchanged.
- **Remaining and rollback:** integrate durable draft identity, principal authorization, verified alias discovery, file access, limits, recipient expansion and rich-text sanitization before routing any live send through this module. Bcc MIME privacy, controlled-mailbox round trip and cross-device revision recovery remain unproved. Keep the existing plain-text send path unchanged; disable the new adapter before rollback. See the [typed contract](../../design/pages/mail.md#delivery-confirmation-contract-simulated-checkpoint).

## M6 · Control delivery

- [ ] Add Send later next to Send. Preview the local date, time, zone, account and recipients. Confirm the exact M5 revision once. Expose Scheduled and held messages in one outbox, discoverable from the conversation.
- [ ] Offer an optional short Undo window before dispatch. Persist the deadline and delivery identity server-side. Serialize cancellation against worker pickup. A successful cancellation restores one editable draft on every device. Editing or rescheduling requires a fresh confirmation.
- [ ] Recheck identity, attachment access, authority and provider support before dispatch. Pause a changed message for review. Never send a missed scheduled message immediately after a long outage without surfacing the delay.
- [ ] Distinguish held, scheduled, submitted, accepted, uncertain and failed. Once submitted, remove Undo unless cancellation can still be confirmed. Test a device clock change, crash on pickup, timeout after acceptance and simultaneous cancellation. Reconcile before retry and prove one delivery.

### M6 pickup and receipt checkpoint

- **Owner and interface:** same M5 confirmation worker; `MailDeliveryPort.transact` supplies the owner-scoped record and current draft, identity, parent access and server time inside one authority fence. It must commit pickup/cancellation atomically and release the transaction before provider I/O. No persistence implementation or provider adapter is installed.
- **Implemented and evidence:** the 21-test M5 fixture run includes both cancellation/pickup orders, server hold/expiry, duplicate pickup suppression and unknown outcomes. Cancellation returns the original draft ID once; actual editable-draft restoration is an integration responsibility. Pickup records submitted before external work. Unknown receipts become uncertain and cannot resubmit. A late accepted receipt reconciles only the same claim; a mismatched claim is rejected. Human confirmation never constitutes provider acceptance.
- **Remaining and recovery:** Send later UI, durable outbox/claims, scheduling zones, outage-delay disclosure, crash detection, provider reconciliation, cross-device Undo and production-equivalent one-delivery proof remain open. A process lost after pickup must be reconciled from submitted/uncertain rather than automatically retried. Integrators must recheck owner/authority under the same fence and keep the adapter disabled until those guarantees exist. Rollback disables dispatch and preserves pending/uncertain records for reconciliation; it must not resend them through the old path.

- **Review repairs verified:** confirmation ID and all three server timestamps now participate in the ordered digest; hydration checks finite values and ordering before pickup, and cancellation verifies stored integrity before returning a draft ID. Verified-but-unsupported sending has its own `unsupported` hold reason at confirmation and pickup. New fixtures cover schedule/identity drift and corrupted draft restoration. The serialized `pnpm exec vitest run apps/api/src/mail/delivery-confirmation.test.ts --maxWorkers=1` run passed all 30 tests. This is fixture proof, not production adapter evidence.

- **Upload boundary review:** pickup now detaches and deeply freezes an allowlisted hydrated envelope. The authority transaction compares complete owner-bound immutable upload descriptors (revision, size, server digest), without reading object bytes. The simulator retrieves and verifies exact object bytes outside that transaction and exposes compact immutable base64; changed objects or failed retrieval cannot replay pickup. Same-claim uncertain delivery can reconcile proven no-effect failure, with runtime negative-proof validation, while accepted outcomes remain terminal. The focused suite passed 32 tests; a strengthened hydrated in-place mutation fixture also passed individually (31 unrelated cases skipped), proving stored subject/identity mutations cannot change the returned envelope. Live object storage/provider adapters remain unintegrated.

## M7 · Find and finish a batch

- [ ] Extend M1 search with editable sender, filename, date, attachment and account filters. Translate supported typed operators to the same visible controls. Preview matching messages within a thread. Save sort and grouping without creating another mailbox. Distinguish incomplete coverage from no match.
- [ ] Add Reply later to keyboard, swipe and row menus. Freeze the chosen set for a focus session. Let one key archive and advance outside the editor. Return to the previous selection on Undo. Preserve unsent replies, skipped items and scroll position after restart.
- [ ] Insert a private snippet by name or shortcut. Preview resolved values in the current account, leave unknown fields editable and prevent accidental placeholder delivery. Do not change recipients or silently send. Check an account switch after insertion.
- [ ] On send, offer “remind me Friday if no one replies”. Start only on confirmed dispatch. Match replies by conversation and participant, distinguish bounces and auto-replies, and reconcile late sync before resurfacing. Reuse the Mail obligation and suppress duplicate Today cards.

## M8 · Mail upkeep

[Operating rules](../../product/workspace-stewardship.md#mail-upkeep) · Extend screening, waiting-on, M1 and M7. Verify local sorting independently of provider actions.

- [ ] Require connector-attested aligned authentication for both alert ingestion and Finance account discovery. Test a missing verdict followed by a forged pass, conflicting results, legitimate split iCloud stamps and duplicate delivery. Unverified mail stays readable without financial signals. Reconcile one verified opt-in provisional alert once.
- [ ] Compare one and two replies, four and five ignored messages and a three-day wait. Adjust for a stated deadline or a later reply. Verify a correction wins and no learned ranking alone changes a provider record. Measure false positives and missed requests before tuning.
- [ ] Before bank alerts can inform Finances, verify provider-attested sender authentication and discard untrusted authentication claims. Test conflicting and unverifiable evidence. Leave the message readable and produce no financial signal when verification fails.
- [ ] At setup, show a real permitted example of needs a reply, waiting and handled. Save corrections, enabled lists, inbox goal and interruption preference. Keep the existing rule-based inbox working after disconnection.
- [ ] Scan changed conversations and due obligations across selected accounts, including filed mail. Match the latest human response, aliases and duplicate deliveries. Preserve a new request inside a receipt or newsletter. Keep a stale account visible without blocking other accounts.
- [ ] Protect prior screening answers and manual returns to Inbox. Exercise an unknown sender, an automated invoice, an already answered thread and a forward from a known sender. Broader sender rules need I5 examples and exceptions. Test the same message with no rule, an exact active rule and a revoked rule.
- [ ] Build a private brief with the ask, facts, date and source link. A Reply decision opens M5 and preserves the obligation on cancellation. Allow private suggested text. Require the person to choose whether to draft and explicitly authorize sending. Verify upkeep cannot write a provider draft, send, unsubscribe or trash, even with execution scopes. A genuine reply retires M7 follow-ups across devices.
- [ ] Show one handled recap grouped by outcome with account identity, checked times and supported Undo. Test provider uncertainty and recovery. A corrected filing stays corrected on the next run. Feed mistaken filings and missed obligations into I8.

## M9 · Group the inbox and preserve the route

[Grouping rules](../../design/pages/decision-inbox.md#group-by-what-the-person-can-resolve) · Extend M3 and the [Expo item review](../../../apps/mobile/src/features/decisions/item-review.tsx). Keep actions and permissions in their owners.

- [ ] Use navigation summaries for Needs you and one decision stack for all entry points. Filter to a single owner and back without creating a second queue. Check that no screen presents a vertical list of decision cards.
- [ ] Project each decision once from its owner, stable ID and current revision. Keep source references and presentations separate. Test Mail, Tasks, Calendar and Finances on one set of live choices, including a message that produces two legitimate outcomes.
- [ ] Collapse exact duplicates before counting. Attach context for related choices while keeping distinct approvals separate. For an eligible batch show count, effect, examples, exceptions and a full selection preview. Bind the answer to each included revision. Recheck membership before acting and retain exclusions and per-item failures.
- [ ] Keep ordered scopes for today, all active and deferred choices with optional workspace, account and action filters. Preserve scoped entry points, one-click reset and return position. Test an empty filter, an urgent item outside the filter and a revoked member. Never expose an unauthorized count.
- [ ] Define the [shared destination](../../design/pages/decision-inbox.md#enter-and-leave-a-review) and migrate assistant, Texting, notification and MCP link producers from broken fallback destinations. Verify sign-in return, exact target, selected set, legacy routes, direct links below a page limit, closed item, wrong owner and back navigation on web, iPhone and Mac.
- [ ] Keep the initial session order and snapshot across pages. Support the Mac queue’s early page fetch. Distinguish skipped, pending, resolved, deferred and newly arrived choices. On an expired cursor preserve the open draft, refresh membership and never infer success from a disappearing page.

## M10 · Answer one question and leave

[Card and session behavior](../../design/pages/decision-inbox.md#one-card-at-a-time) · Reuse the [shared card](../../../apps/mobile/src/features/decisions/decision-stack.tsx), [deferral API](../../../apps/api/src/routes/decision-deferrals.ts) and [existing inverses](../pr-undo-decision-stack.md).

- [ ] Remove direct send from reply-card gestures. Swipe Yes on Jo’s suggestion and verify one reversible private draft, zero sends, seven remaining needs, five decisions and the same deadline. Require separate confirmation of the exact draft to send.
- [ ] Use the workspace color for Yes plus explicit outcome labels. Verify Undo of both answers, restore the same choice and keep direct send, RSVP and repair outside swipe actions. Saving Jo’s draft leaves seven needs and five decisions.
- [ ] Give every card a concrete title, consequence, domain action labels, supporting source and revision-safe edit path. Preserve accessible names when domain content supplies its own heading. Test one-tap binary answers, a category picker, a declined recommendation, three-way RSVP and a sensitive approval that requires opening its preview.
- [ ] Distinguish Next for this pass, Show later across devices, and an explicit negative answer. Preserve existing day-based deferrals while adding timed return, early retrieval and cancellation. Recheck the local zone, cutoff and latest revision on return. Never move a real deadline, reset an ignored question on refresh or turn a deferral into notification consent.
- [ ] Freeze the target while reading, swiping or editing. Announce a new urgent item without replacing the active card. Handle a concurrent answer, changed evidence, expired preview, account switch and revoked permission before accepting input. Never attach an unfinished response to the next card.
- [ ] Serialize submissions and reconcile after timeout. Confirm through the owning domain before counting completion. Keep an unresolved case visible after a failed repair or cancelled editor. One Sonner toast follows a deliberate action. Offer only a supported inverse and revalidate on Undo. Restore focus to the right question on failure or reversal.
- [ ] Make the complete flow operable without gestures. Test VoiceOver actions, keyboard shortcuts outside editors, reduced motion, large text, narrow drawers, escape and focus restoration. Verify a person can stop after one answer and return to unresolved work without reopening the last completed item.

## Acceptance journey

- [ ] Start a three-purchase review from a message. Exclude one, change another on a second device and retry the preview. Only the selected, freshly confirmed rows change. The separate flight decision remains untouched. Next leaves a choice open, Show later returns it once, and a duplicate alert produces no second answer.
- [ ] Mix 20 routine receipts with one request for a missing invoice from a known sender. Expect one reply choice, no duplicate task and no outgoing message. Reply on another device and rerun. The choice clears and the recap links every handled thread.
- [ ] With two similar invoices in different accounts, find the PDF, answer from the right alias with a corrected file, cancel from a second device and reschedule. Verify one accepted copy, one restored search position and no follow-up after a human reply.
- [ ] Queue Mail and Finance questions during quiet hours. Resolve one on desktop before morning. Confirm one alert for the survivor, answer it twice and observe one effect. Repeat with notifications disabled and resolve from Reviews.
- [ ] Run one mixed request on each supported host, interrupt one child and resume it. Verify linked receipts, a single final answer, no data from unauthorized sources and a usable [recovery path](README.md#how-to-close-a-slice).
