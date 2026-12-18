# 4. Communication

[Master plan](README.md) · [Mail](../../design/pages/mail.md) · [Texting](../../product/texting-operations.md) · [Inbox architecture](../../architecture/0006-texting-inbox.md) · [Reviews](../../design/pages/reviews.md)

**Job.** Handle the one message that needs a response, on the channel at hand, without receiving it again elsewhere. Silence is normal when nothing needs a decision. An unanswered question stays in its workspace even when alerts are muted.

**Assume integrated.** Keep current Mail screening, rules, snooze, drafting, channel attribution, chat transport, bounded Finance SMS and Calendar intake. A shared channel alone cannot interpret a general text or authorize an external action.

## M1 · Complete Mail triage

- [ ] Run [I6–I8](05-personal-intelligence.md#i6--trace-every-action) across two accounts including Sent, archived, spam and unlabelled messages. Compare provider message IDs, original headers, bodies and attachment bytes with the export and scoped agent reads. Count a message with two labels once. Detect a skipped page and a request incorrectly filed as a receipt, then trace the rule and reverse the filing without resending anything.
- [ ] With upkeep off, find a receipt across two inboxes, inspect the attachment, reply from the receiving account and file the thread. Verify keyboard and phone flows preserve sender identity, search position and provider state. Count every avoidable trip to a provider app.

- [ ] **Mail** publish a per-account matrix for read, archive, labels, move, star, spam reversal, snooze, unsubscribe, attachments, drafts and send. Request incremental scopes only for selected actions. Keep provider filter creation separate from local rules.
- [ ] Finish saved smart views by sender, account, date, attachment, message intent and reply state. Support keyboard triage and a bounded batch with “done for now”. Preserve selection and account identity across partial sync and result paging.
- [ ] Add provider-supported spam and unsubscribe previews. Verify the actual provider action or supported list mechanism, never follow arbitrary body links. Explain scope and irreversible consequences. A list named “unsubscribe” has no external effect.
- [ ] Show exact recipients and sending account before human-confirmed send, reply or forward. Reconcile uncertain delivery before retry. Report per-message outcomes in bulk and offer Undo only for reversible changes. Keep permanent deletion separate.
- [ ] Offer reviewed fields and a versioned source link to the owning workspace for a task, reminder, invite proposal or receipt lead. Tasks, Calendar and Finances own those writes through C6, P3 or F1. Keep correspondence follow-ups in Mail. A changed message invalidates the preview.
- [ ] Extend rules with bounded examples and non-matches, start date, precedence, conflicts, dry run, revocation and rollback review through I5. Test mixed accounts, a malicious attachment, a provider expiring during batch work and changed source membership.

## M2 · One interruption policy

- [ ] **Messaging** accept a typed intent from each workspace with stable work ID, required action, consequence, urgency, privacy limit, expiry and deep link. Track channel attempts separately. Suppress repeats when only wording or confidence changes.
- [ ] Combine global policy, explicit workspace overrides, local zone, consent and channel capabilities. Channels may narrow eligibility or detail. A locked phone defaults to counts. Keep push, in-app, email and SMS delivery receipts independent of work completion.
- [ ] Default proactive silence to 10 pm–8 am locally. Support custom hours and “any time”. Default repeat eligibility to seven days with custom and never options. Recheck unresolved state, ownership and consequence before releasing held work. Direct replies bypass proactive delay.
- [ ] Consolidate eligible items into one alert across workspaces. Route C6 assignment and join notifications and P5 ritual prompts through the same policy. Test zone changes, two hosts rediscovering one item, a changed consequence and resolution from another device.

## M3 · One decision inbox

[Routing and examples](../../product/workspace-stewardship.md#one-inbox-across-four-workspaces) · Integrate M8, C9, D6, P8 and F12.

- [ ] Classify each outcome as handled, waiting, needs a choice, requires an explicit workflow or belongs in a report. Bind one stable owner and choice ID to the evidence. A shared message can yield distinct outcomes, never duplicate cards for the same choice.
- [ ] Rank time-sensitive consequences and blockers before optional improvements. Enforce Today’s five-need limit without losing the full Reviews queue. Test a sixth item, a bounded Finance batch, deterministic ordering without a coordinator and an empty queue with a stale source.
- [ ] Show recommendation, reason, consequence and source before acceptance. Support No, Edit and Later where meaningful. Preview recipients and outward effects separately. Preserve nonbinary provider replies. Deduplicate related questions without combining distinct decisions or approval scopes.
- [ ] Recheck owner, access, proposal version, source and outcome on answer. Reflect pending, confirmed, failed and superseded states across every surface. A stale tap changes nothing. Clear pending alerts on resolution. Test Undo after a later edit, two simultaneous answers and a materially changed consequence.

- [ ] Replay a mixed day with ordinary receipts, one missing invoice and a changed recurring bill. Apply only approved rules. Surface the two exceptions once each with evidence, a proposed answer and an edit path. Resolve one from its workspace and confirm the inbox and notification queue update without another prompt.

- [ ] **Reviews** bring the outstanding choices into one authenticated decision inbox with exact links back to domain decisions. Keep existing scoped views. Preserve filters, source health, stable pagination and focus. Never expose excluded counts or revert to an unrelated account screen.
- [ ] Use the shared decision card for eligible Mail, Tasks, Calendar, chat and Finance reviews. Show target, reason and effect. “later” defers presentation only. Continue after confirmed resolution. Provide buttons and keyboard actions alongside gestures.
- [ ] Keep recovery steps visible until resolved by the domain. Distinguish waiting for a provider from needing the person. Test an expired proposal, denied source, stale offline card, revoked session and a deep link after sign-in.

## M4 · General texting

- [ ] **Messaging** persist inbound identity before acknowledging delivery. Verify sender binding and consent, handle stop requests, claim once and enqueue promptly. Add catch-up for missed messages, abandoned claims and uncertain sends. External schedules remain a fallback.
- [ ] Classify an exact answer, new request or ambiguity. Bind each numbered reply to one outbound message, item and proposal revision. Accept unnumbered answers only for a single unambiguous question. Ask “which appointment?” before acting on multiple matches.
- [ ] Route scoped child requests via I4. “move my errand and check the bill” should yield one reply that distinguishes a confirmed move from a pending lookup. Retry the failed child only. Keep in-app replies working without SMS enrollment.
- [ ] Compose up to three numbered questions, one unified Reviews link for multiple items and an exact item link only when needed for a single question. Use the current local date at send time. Never put sensitive values or authority in URLs.
- [ ] Restrict SMS approvals to supported reversible, unexpired proposals. Enforce current owner policy server-side. Test a forwarded answer, renumbered batch, revoked grant, opt-out during dispatch, duplicate webhook and crash after provider submission. Reconcile before resending.

## M5 · Finish a reply

[Mail comparisons](standalone.md#mail) · Build on M1 and the [draft contract](../../design/pages/mail.md).

- [ ] Map each connected account to verified sending addresses, reply-to behavior and signature. Default to the receiving identity where supported. Show From before typing and after restore. If an alias disappeared, keep the draft and require a new choice.
- [ ] Add Reply all with editable recipient chips and expandable Cc and Bcc. Deduplicate the person’s aliases, flag unexpected external recipients and show the expanded envelope before confirmation. Never quote blind recipients or expose them to another addressee.
- [ ] Preserve simple emphasis, links, lists, quotes and a plain-text alternative in a versioned draft. Sanitize paste, support keyboard formatting and preview any loss before conversion. Keep plain text fully usable.
- [ ] Let a person pick, drop, preview, replace or remove a file. Bind bytes, filename, type, size, owner and upload completion to the exact draft revision. Enforce provider limits, recover partial uploads and expire abandoned objects. Never silently substitute a public link.
- [ ] Round-trip the same draft between phone and desktop, through MIME delivery to a controlled mailbox and the Sent copy. Verify byte equality, recipient privacy and readable fallback. Gate each control by end-to-end provider support. Block send on a changed file, stale grant or unfinished upload.

## M6 · Control delivery

- [ ] Add Send later next to Send. Preview the local date, time, zone, account and recipients. Confirm the exact M5 revision once. Expose Scheduled and held messages in one outbox, discoverable from the conversation.
- [ ] Offer an optional short Undo window before dispatch. Persist the deadline and delivery identity server-side. Serialize cancellation against worker pickup. A successful cancellation restores one editable draft on every device. Editing or rescheduling requires a fresh confirmation.
- [ ] Recheck identity, attachment access, authority and provider support before dispatch. Pause a changed message for review. Never send a missed scheduled message immediately after a long outage without surfacing the delay.
- [ ] Distinguish held, scheduled, submitted, accepted, uncertain and failed. Once submitted, remove Undo unless cancellation can still be confirmed. Test a device clock change, crash on pickup, timeout after acceptance and simultaneous cancellation. Reconcile before retry and prove one delivery.

## M7 · Find and finish a batch

- [ ] Extend M1 search with editable sender, filename, date, attachment and account filters. Translate supported typed operators to the same visible controls. Preview matching messages within a thread. Save sort and grouping without creating another mailbox. Distinguish incomplete coverage from no match.
- [ ] Add Reply later to keyboard, swipe and row menus. Freeze the chosen set for a focus session. Let one key archive and advance outside the editor. Return to the previous selection on Undo. Preserve unsent replies, skipped items and scroll position after restart.
- [ ] Insert a private snippet by name or shortcut. Preview resolved values in the current account, leave unknown fields editable and prevent accidental placeholder delivery. Do not change recipients or silently send. Check an account switch after insertion.
- [ ] On send, offer “remind me Friday if no one replies”. Start only on confirmed dispatch. Match replies by conversation and participant, distinguish bounces and auto-replies, and reconcile late sync before resurfacing. Reuse the Mail obligation and suppress duplicate Today cards.

## M8 · Mail upkeep

[Operating rules](../../product/workspace-stewardship.md#mail-upkeep) · Extend screening, waiting-on, M1 and M7. Verify local sorting independently of provider actions.

- [ ] At setup, show a real permitted example of needs a reply, waiting and handled. Save corrections, enabled lists, inbox goal and interruption preference. Keep the existing rule-based inbox working after disconnection.
- [ ] Scan changed conversations and due obligations across selected accounts, including filed mail. Match the latest human response, aliases and duplicate deliveries. Preserve a new request inside a receipt or newsletter. Keep a stale account visible without blocking other accounts.
- [ ] Protect prior screening answers and manual returns to Inbox. Exercise an unknown sender, an automated invoice, an already answered thread and a forward from a known sender. Broader sender rules need I5 examples and exceptions. Test the same message with no rule, an exact active rule and a revoked rule.
- [ ] Build a private brief with the ask, facts, date and source link. A Reply decision opens M5 and preserves the obligation on cancellation. Verify no autonomous composition, send, unsubscribe or trash, even with execution scopes. A genuine reply retires M7 follow-ups across devices.
- [ ] Show one handled recap grouped by outcome with account identity, checked times and supported Undo. Test provider uncertainty and recovery. A corrected filing stays corrected on the next run. Feed mistaken filings and missed obligations into I8.

## Acceptance journey

- [ ] Mix 20 routine receipts with one request for a missing invoice from a known sender. Expect one reply choice, no duplicate task and no outgoing message. Reply on another device and rerun. The choice clears and the recap links every handled thread.
- [ ] With two similar invoices in different accounts, find the PDF, answer from the right alias with a corrected file, cancel from a second device and reschedule. Verify one accepted copy, one restored search position and no follow-up after a human reply.
- [ ] Queue Mail and Finance questions during quiet hours. Resolve one on desktop before morning. Confirm one alert for the survivor, answer it twice and observe one effect. Repeat with notifications disabled and resolve from Reviews.
- [ ] Run one mixed request on each supported host, interrupt one child and resume it. Verify linked receipts, a single final answer, no data from unauthorized sources and a usable [recovery path](README.md#how-to-close-a-slice).
