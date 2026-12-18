# Could this be the only app someone opens?

[Delivery plan](README.md) · [Master requirements](../../product/master-plan.md) · [Interaction principles and review questions](patterns.md)

## How to read the findings

On December 18, 2026, we compared 19 products’ published workflows with the workspace contracts, client and service code, and incoming work. We chose products for particular jobs, from fast replies to reconciling a bank account. These are documentation comparisons. We have no head-to-head usability results yet. The links describe the reference behavior. The judgments, effort targets and examples below are proposals for nohmi.

**Build first** covers jobs where a person would still need a second client, lose context or risk a wrong result. **Next** removes repeated setup and handles less frequent cases. Check the linked task before building. Some gaps extend an existing capability or lack acceptance evidence. The comparison does not establish that every client lacks every part.

### What counts as underway

The [reconciliation](reconciliation.md) covers the subsequent knowledge base merge and maps
the remaining acceptance work. The following implementation comparison predates that docs change.

Start with the [original integration set](sources/README.md) and [main at 45f8e0330](https://github.com/coopersully/personal-os/tree/45f8e0330b0b9aea9d421a84bc8cd0e2095dbdaa). The three open Tasks branches match the register. Assume [PR #466 — Task onboarding](https://github.com/coopersully/personal-os/pull/466), [PR #470 — Daily checklist](https://github.com/coopersully/personal-os/pull/470) and [PR #473 — Sunday planning](https://github.com/coopersully/personal-os/pull/473) contribute their user flows once. Use the [shared Tasks agent](../pr-tasks-agent.md) for host registration and evidence-based completion. Follow the [current charter](../../product/tasks-workspace-charter.md) for Sunday ownership.

Also credit [PR #651 — Finance commitments and protection floor](https://github.com/coopersully/personal-os/pull/651). Its [knowledge update](https://github.com/coopersully/personal-os/blob/8e2876a5717567a5fdda116131027dd6148ba881/docs/product/workspace-stewardship.md) and [evidence contract](https://github.com/coopersully/personal-os/blob/8e2876a5717567a5fdda116131027dd6148ba881/docs/engineering/finance-position-evidence.md) distinguish personal statements, agent judgment and estimates. Upkeep can estimate missing commitments and a protective minimum, explain them and ask for confirmation without overwriting a supplied figure. Carry those distinctions through every scenario. The remaining dependency change, [PR #649 — Dependency updates](https://github.com/coopersully/personal-os/pull/649), adds no workspace journey.

## Mail

**Job** · Find last month’s invoice, answer from the address it reached and get back to the next conversation. The [combined inbox and draft contract](../../design/pages/mail.md), [composer](../../../apps/mobile/src/features/mail/composer-fields.tsx) and [keyboard controls](../../../apps/mobile/src/features/mail/keyboard.ts) cover the starting point. M1 already owns saved filters, filing, unsubscribe and provider checks. Outbound files and formatting explicitly stop at the current plain-text draft boundary.

| What makes the reference fast | What to change in nohmi |
| --- | --- |
| [Gmail search](https://support.google.com/mail/answer/7190?hl=en) combines operators. [Notion Mail](https://www.notion.com/releases/2025-04-15) lets people sort custom inbox views by sender or topic. | **Improve.** Let a person remove or edit a filename or sender filter without retyping the query. Save grouping with the view. Show which account is missing results. M7 |
| [Gmail](https://support.google.com/mail/answer/22370?hl=en) offers alternate sending addresses and [files](https://support.google.com/mail/answer/6584?hl=en) in compose. | **Keep** both in the reply. Carry the verified identity and matching signature through account switches. Preserve the file, formatting and private recipients through draft recovery. M5 |
| [Gmail](https://support.google.com/mail/answer/2819488?hl=en) gives a short cancellation window and [scheduled mail](https://support.google.com/mail/answer/9214606?hl=en) can return to drafts. | **Improve.** Show the last cancellable moment, even on another device. Drop any suggestion that Undo can recall accepted mail. M6 |
| [HEY](https://help.hey.com/article/764-focus-and-reply) isolates replies marked for later. [Superhuman](https://help.superhuman.com/hc/en-us/articles/46005686571149-Snippets) inserts reusable text with placeholders and [resurfaces unanswered mail](https://help.superhuman.com/hc/en-us/articles/46005666142733-Remind-Me). | **Keep** a finite reply session and quick insertion. **Improve** the exit. Resume where you stopped and retire follow-ups on a real reply. Drop a second copy of the conversation in Tasks. M7 |

**Build first** · [M5](04-communication.md#m5--finish-a-reply) and [M6](04-communication.md#m6--control-delivery). A reply starts on the correct identity without reselecting it. One action from the outbox should restore a cancellable message for editing. **Next** · [M7](04-communication.md#m7--find-and-finish-a-batch). Archive with one key or swipe. When the last reply is handled, return to the prior view without refilling it with arrivals. Upkeep may ask “follow up on the invoice?” and open an editable draft. Sending remains a separate act.

## Tasks

**Job** · Save something mid-conversation, know what can start today and finish the right step. The [charter](../../product/tasks-workspace-charter.md) already separates deadlines from reservations. C1–C3 cover parsing, views and repeats. Onboarding, local holds and a checklist do not answer “when should I start thinking about this?” or let a person reuse an entire project.

| What makes the reference fast | What to change in nohmi |
| --- | --- |
| [Reminders](https://support.apple.com/guide/iphone/create-reminders-iph88463e18/27/ios/27) is in the iPhone share sheet. [Things 3](https://culturedcode.com/things/support/articles/2249437/) captures from another Mac app with Quick Entry and Autofill. | **Keep** capture in place. Offer the source link with a removable preview. Drop copying the whole message or pasting it into a shared project. C7 |
| [Todoist](https://www.todoist.com/help/todoist/features/introduction-to-deadlines-in-todoist-uMqbSLM6U) separates a work date from a cutoff. [Things 3](https://culturedcode.com/things/support/articles/4001304/) surfaces upcoming and evening work. | **Improve.** Give a task a day to surface without reserving a slot. Let one gesture defer work to tonight while the Friday deadline stays put. C7 |
| [Reminders](https://support.apple.com/en-us/102484) can cue by place and [reuse a list](https://support.apple.com/guide/iphone/work-with-templates-iph3735c6147/ios). [Linear](https://linear.app/docs/project-templates) repeats projects and [shows dependencies](https://linear.app/changelog/2020-03-04). | **Keep** place cues as an opt-in convenience. **Improve** templates by asking for the new date once and deriving the next unblocked step. Drop copied collaborators and old evidence. C7–C8 |
| [Streaks](https://streaksapp.com/) puts a timer on the lock screen and shows when activities happen. | **Keep** start and stop within reach. **Drop** streak resets. Show progress against the chosen weekly target with a way to correct the underlying entries. D5 |

**Build first** · [C7](01-commitments.md#c7--capture-and-plan-a-day). Aim for one shortcut, a title and Save. Check Upcoming inside Lists and Projects. **Next** · [C8](01-commitments.md#c8--reuse-a-project) and [D5](02-personal-development.md#d5--measure-a-session). Start another trip from the packing project, or time a walk directly in Habits. An empty day keeps capture available. Upkeep may ask “start packing tonight?” without reserving time or changing the flight date.

## Calendar

**Job** · Set up a meeting across zones, negotiate a conflict and get there. The [event draft](../../../apps/mobile/src/features/calendar/event-draft.ts) handles account-zone wall time. The [Calendar agent](../pr-calendar-agent.md) can use agreed times. P1–P3 cover capacity, edits, calendar sets, RSVPs and booking links. A booking link alone leaves the awkward work of renegotiating an existing invitation.

| What makes the reference fast | What to change in nohmi |
| --- | --- |
| [Fantastical](https://flexibits.com/fantastical/help/adding-events-and-tasks) previews typed events on the grid. [Calendar sets](https://flexibits.com/fantastical/help/calendar-sets) change the visible calendars together. | **Keep** the editable preview. **Improve** the conflict check by naming hidden constraints generically and keeping the selected destination visible. P6 |
| [Notion Calendar](https://www.notion.com/help/time-zones) shows multiple zones and lets people travel temporarily. | **Keep** a second clock at the selected slot. Remove mental date conversion by showing both local dates in the editor and outgoing proposal. P6 |
| [Google Calendar](https://support.google.com/calendar/answer/37135?hl=en) lets a guest suggest a different time from an invitation. | **Improve.** Prefill a feasible alternative and show who receives it. Drop any automatic decline or implication that the organizer accepted. P7 |
| [Apple Calendar](https://support.apple.com/guide/calendar/add-location-and-travel-time-to-events-icl43600/16.0/mac/26) attaches travel and departure cues to places. [Notion Calendar](https://www.notion.com/help/how-to-use-notion-notetaker) connects meeting entry and notes. | **Keep** one timely action to join or leave. Offer private preparation and follow-up links on the occurrence. Drop automatic sharing or recording. P7 |

**Build first** · [P6](03-intelligent-planning.md#p6--enter-once-and-compare-zones) and the counterproposal in [P7](03-intelligent-planning.md#p7--negotiate-and-attend). One entry and one confirmation for an ordinary local event. **Next** · Show Join or Directions from the next event with one action. Show an exact departure time only with a reliable estimate. Upkeep can ask “suggest 10 am instead?” with both clocks and a recipient preview.

## Finances

**Job** · Verify a charge, see its effect before payday and resolve an exception. Reuse [ledger checks](../../../apps/mobile/src/features/finances/ledger-checks.tsx), [scenario comparisons](../../../apps/mobile/src/features/finances/scenarios.tsx), [reimbursement evidence](../../design/pages/finances.md#reimbursement-receipt-evidence) and the [position calculation](../../../apps/api/src/finance/position.ts). F1–F3 already own account repair, forecasts, budget modes and monthly close. The remaining gap is following the same dollars through those tools.

| What makes the reference fast | What to change in nohmi |
| --- | --- |
| [Copilot Money](https://help.copilot.money/en/articles/11157550-quick-start-guide) suggests a category in review. [Monarch](https://help.monarch.com/hc/en-us/articles/5528707082516-Reviewing-Transactions) flags particular transactions for attention. | **Improve.** Review exceptions in place, keep the evidence one tap away and distinguish correcting this charge from training a rule. F9 |
| [YNAB](https://support.ynab.com/en_us/finding-your-cleared-balance-to-reconcile-an-overview-BkH27l_A9) compares cleared balances. [Copilot](https://help.copilot.money/en/articles/5325170-refund-and-reimbursement-transactions) explains how to handle refunds across months. | **Keep** the cleared comparison. **Drop** manual date shifting. Link a credit to its purchase and let a person see both the posting month and adjusted cost. F9 |
| [Monarch](https://help.monarch.com/hc/en-us/articles/4890751141908-Tracking-Recurring-Expenses-and-Bills) places bills and income on a calendar. [Rocket Money](https://help.rocketmoney.com/en/articles/4649463-subscription-cancellation-faqs) tracks cancellation requests. | **Improve.** Trace the low day to a charge, distinguish an estimate from a bill and follow a cancellation through the next posting. F10–F11 |
| [SoFi](https://support.sofi.com/hc/en-us/articles/sofi-money-autopilot?from=search%3Aset+up+vaults) directs paycheck shares into Vaults. [Monarch](https://help.monarch.com/hc/en-us/articles/44373182867476-Using-Save-Up-Goals) exposes over-allocation across goals. | **Keep** named purposes and the available remainder. **Drop** automatic money movement. Model a payday split and show how much is actually backed by balances. F10 |
| [Chase](https://www.chase.com/digital/customer-service/helpful-tips/credit-cards/mobile/report-transaction) starts a dispute at the transaction and shows its progress. | **Keep** the starting point. Hand off to the institution and preserve the reference. Never imply a report was filed because the bank opened. F11 |

**Build first** · [F9](06-product-completion.md#f9--verify-and-correct-a-charge) and [F10](06-product-completion.md#f10--see-when-money-runs-short). Open the low day from the verdict, then the contributing bill. **Next** · [F11](06-product-completion.md#f11--follow-a-charge-to-resolution). Upkeep can ask “still being charged after cancellation?” on new evidence. No routine success alert, projected savings booked as income or invented bank status.

## Prove the switch

Run the four fixtures in the [master plan](../../product/master-plan.md#standalone-workspace-tests) using the participant’s usual tools and then nohmi with upkeep off. Alternate the order between participants. Use equivalent synthetic accounts, include a mid-flow interruption and repeat with authorized upkeep. Record time, actions, copied fields, app switches, mistakes and recoveries for each run. Count a necessary bank handoff separately. A faster result with the wrong sender, date, recipient or balance fails.

Apply [F8](06-product-completion.md#f8--release-and-research) and the [seven review questions](patterns.md#review-questions). Accept the proposed shortcuts only if people can predict the result and recover on keyboard, touch and assistive technology. Use the same records and permission checks in the UI, API and authorized MCP tools. Document human-only steps. Use [Sonner](../../design/feedback.md) for discrete action feedback and keep durable state on the underlying item. Never let a fleeting toast be the only way to find pending work.
