# Interaction decisions to test

[Plan](README.md) · [Design principles](../../design/principles.md)

For the December 18 comparison of complete workflows, see [standalone workspace gaps](standalone.md).

These comparisons inform the proposals. The last column is a design choice for nohmi. Each linked source describes the interaction in the middle column. The release study in F8 tests whether the choice actually saves work.

| Reference | Familiar shortcut or default | Keep, improve or drop |
| --- | --- | --- |
| [Reminders](https://support.apple.com/en-us/102484) | Capture with Siri and break work into subtasks | Keep voice capture. Offer a linked source instead of asking for the same context twice. |
| [Todoist](https://www.todoist.com/help/todoist/features/complete-a-task-with-a-recurring-date-dmI6SVqdP) | Complete once to advance a recurring date | Keep one-tap completion. Preview which occurrence will appear next. |
| [Things](https://culturedcode.com/things/blog/2026/08/repeating-to-dos-refined/) | Surface the next repeat on its day | Keep future copies out of today. Explain missing and skipped dates in history. |
| [Linear](https://linear.app/docs/creating-issues) | Create another issue on a cadence | Improve the choice between calendar cadence and elapsed time since completion. Show the next three dates. |
| [Notion Calendar](https://www.notion.com/help/availability-blocking-and-time-zones) | Share availability from the calendar | Keep selection on the grid. Exclude private buffers without asking the person to redraw them. |
| [Fantastical](https://flexibits.com/fantastical/help/openings) | Reuse availability templates and calendar sets | Improve the default by showing which hidden calendars constrain the offer. |
| [Google Calendar](https://support.google.com/calendar/answer/11608416?hl=en) | Book from an appointment schedule | Keep a shareable link. Recheck the last slot before confirming. |
| [Apple Calendar](https://support.apple.com/en-hk/guide/calendar/icl1019/mac) | Respond from the invitation | Keep response choices together. Show a conflict before asking for a reply. |
| [Superhuman](https://help.superhuman.com/hc/en-us/articles/46005619081101-Default-Split-Inbox) | Switch between focused inboxes | Keep quick switching. Drop a separate queue for each agent. |
| [Gmail](https://support.google.com/mail/answer/15433283) | Request unsubscribe from the message | Keep the source action. Explain what the sender will receive. |
| [Notion Mail](https://www.notion.com/nl/releases/2025-04-15) | Describe what should receive a label | Improve the preview with a match and a counterexample before activation. |
| [HEY](https://www.hey.com/features/the-screener/) | Screen a new sender | Keep one decision per sender. Check prior answers first. |
| [Copilot Money](https://help.copilot.money/en/articles/11157550-quick-start-guide) | Suggest categories during review | Keep a one-tap correction. Offer the evidence behind the suggestion. |
| [Monarch](https://help.monarch.com/hc/en-us/articles/360048393372-Transaction-Rules) | Reuse a rule on later transactions | Improve the control by previewing exceptions and the affected period. |
| [YNAB](https://support.ynab.com/en_us/getting-started-with-targets-ryAEP08xC) | Distinguish refilling a target from adding to it | Keep that distinction visible when showing a proposed rollover. |
| [Rocket Money](https://help.rocketmoney.com/en/articles/2185531-managing-your-bills-and-subscriptions) | Group bills and subscriptions | Keep one recurring item to inspect. Show uncertain matches once. |
| [Sunsama](https://help.sunsama.com/docs/getting-started/basics/daily-planning-the-basics/) | Compare planned workload with the day | Improve the starting point by calculating protected time before asking for choices. |
| [Live Activities](https://support.apple.com/guide/iphone/access-features-from-the-lock-screen-iphcd5c65ccf/27/ios/27) | Act from the lock screen | Keep a direct return path. Hide sensitive titles by default. |
| [Apple Weather](https://support.apple.com/en-gb/guide/iphone/iph39ae9474a/27/ios/27) | Choose alerts by place and event | Keep signals tied to a consequence. Drop routine success interruptions. |
| [Messages](https://support.apple.com/guide/iphone/send-and-reply-to-messages-iph82fb73ba3/26/ios/26) | Reply inline to one message | Keep the reply target visible when several questions are open. |
| [WhatsApp](https://faq.whatsapp.com/3240283752856917/?cms_platform=web&locale=en_US) | Quote the specific message being answered | Improve plain SMS with exact numbered references when quoting is unavailable. |
| [Beeper](https://help.beeper.com/instagram) | Read several services in one inbox | Keep one conversation. Preserve the answering workspace and its permissions. |
| [Apple Notes](https://support.apple.com/en-ie/102288) | Build reusable views from tags | Keep exact filtering. Drop mandatory filing before capture. |
| [Mem, historical](https://get.mem.ai/blog/mem-is-shutting-down) | Capture with a shortcut and retrieve by clues | Keep low-friction capture. Preserve exportable records independent of the host. |
| [ChatGPT](https://help.openai.com/en/articles/8590148-memory-in-chatgpt) | Inspect or limit remembered context | Bring the correction next to the affected suggestion. |
| [Claude](https://support.claude.com/en/articles/12123587-import-and-export-your-memory-from-claude) | Import and export remembered context | Keep portability. Preview conflicts before importing a claim. |

## Interaction contract

Use one editable proposal at the point of consequence. Show a recommended action, the affected object and a short reason. For a safe binary choice, swiping right or left performs the visible action on that side. Both answers count and support Undo. **Next** skips for this pass without recording an answer. **Show later** saves a return time. Provide buttons, keyboard and screen-reader equivalents. Keep external sends, invitations, payments, destructive actions and uninspected batches out of swipe gestures. Editing returns to the same card. If a provider has three distinct replies, show all three. The recommendation never operates as consent.

| Moment | Quiet state | Proposed copy and first action | After the action |
| --- | --- | --- | --- |
| Capture | Empty inbox keeps capture available | “call sam on friday?” · save or edit | “task added” · undo |
| Reflection | No prompt outside the chosen window | “log a 20-minute walk?” · log or skip | “walk recorded” · edit |
| Conflict | “you’re clear” only with fresh coverage | “move the draft to 3 pm?” · move or keep 8:30 | “checking calendar” then “moved to 3 pm” · undo |
| Correspondence | No badge for handled mail | “file future receipts here?” · preview or skip | Show the exact matches before activating a rule. |
| Memory | No demand to review stable facts | “only on weekdays?” · correct or keep | “preference updated” · inspect the revision |
| Finance | Amount and evidence date | “check this balance?” · review or later | “waiting for bank data” while evidence is missing. With current data, show the exact difference and open unmatched postings. Confirm reconciliation only when the evidence balances. |

One Sonner toast follows a deliberate action through pending, confirmed or failed. Preserve the draft on failure. Keep durable evidence on the item. Hide Undo after an incompatible edit and offer the current record. A passive refresh adds no success toast. See [feedback](../../design/feedback.md).

## Review questions

1. **Familiarity.** Can people complete the matching shortcut above without learning a new navigation system?
2. **Clarity.** Can they describe the result in one sentence before acting?
3. **Work removed.** Compare the same job manually and with assistance. Count re-entered facts, app switches and repeated questions.
4. **Decision cost.** Verify each recommendation has a visible alternative, and each multi-way choice reflects a real domain distinction.
5. **Control.** From the result, find its evidence and reverse a reversible action. Identify who receives an irreversible one before committing.
6. **Restraint.** Remove redundant text, badge or color and repeat with accessibility settings enabled.
7. **Predictability.** Ask participants what happens next, then compare their prediction with the actual record. Treat a wrong prediction as a finding.

## Decisions to settle at the owning slice

- C1 needs the next import provider. Prioritize the most requested source with stable external IDs. Until selected, prove re-import using fixtures and keep the iPhone copy unchanged.
- P3 needs a supported provider and authority model for public booking. Start with private availability previews and disable external publication until cancellation and conflict handling are proven.
- I2 needs a privacy and retention decision for semantic indexing. Prefer a rebuildable, owner-isolated index and keep text retrieval available without it.
- M6 needs a cancellation window and a decision on how late a scheduled message can safely go out. Test a short hold and require review after a missed delivery window. Verify cancellation across devices before offering Undo.
