# Decision stack

[PR #613 — Decision stack](https://github.com/coopersully/personal-os/pull/613). This Markdown checklist is the task record for this effort. Sources: [design principles §3](../design/principles.md#3-make-every-decision-a-boolean) and the coordinator's single yes/no stack in [workspace agents](../specs/workspace-agents.md).

- [x] Shared `DecisionStack`: one card at a time, swipe right Yes / left No, Yes/No buttons, VoiceOver actions, Reduce Motion, count of cards waiting behind.
- [x] One Sonner toast per answer. Undo is offered only from a caller's real inverse. A failure shows one error and the card comes back. No inline result copy.
- [x] Today's Decide section uses the stack.
- [x] The Finance decisions route uses the stack instead of a vertical list and keeps its editor, note, reminder and read-failure behavior.
- [x] Tests: buttons, accessibility actions, Undo, failure, swipe, and the Finance route.
- [ ] Offer Undo once a schedule-proposal or Finance-review inverse API exists.
- [ ] Move the Tasks and Calendar decision routes to the stack (out of this PR's scope).
- [ ] Move the cross-workspace queue (chat and Mail) to the stack.
