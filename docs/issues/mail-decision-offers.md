# Mail decisions offer what would finish them

Requested by Cooper on Dec 31, 2026: a Mail decision said “Finish this reply” about a form he had to fill
out before an appointment. Nobody was waiting for a reply. It should offer a reminder ahead of the
appointment, and Mail's agent should consider when a task, a reminder or a calendar event helps more than a
reply. The rules are in [the Mail page](../design/pages/mail.md) and
[who owns what](../specs/workspace-agents.md).

## Decisions

- [x] A decision can carry one offer: a reminder, a task or an event. It never has replies as well.
- [x] The card asks about the offer and its buttons name the result. Only a decision about words to send
  still says “Finish this reply” or “Send this reply”.
- [x] A yes makes the reminder or task and settles the decision together. Undo takes both back, unless the
  person changed what was made.
- [x] An event opens its own form first, so the calendar and time can be checked.
- [x] A decision with nothing to offer asks whether it is done.
- [x] A reminder whose time has passed is no longer offered.

## Agents

- [x] Mail's instructions say when to give replies, a reminder, a task, an event or none of them, and to
  revise open decisions that have neither replies nor an offer.
- [x] Only the person can say yes to an offer. An agent's Mail access can't make a task or a reminder.
- [x] Mail and Tasks never ask about the same message twice. Mail may still offer a reminder ahead of the
  deadline of a task the person already accepted.

## Evidence

- `managed-service.integration.test.ts`: yes, Undo, refusals and no second question.
- `tasks-agent.integration.test.ts`: Tasks leaves a message to Mail.
- `mail-ask.test.tsx`: each card, its answers, Undo and failures.
- `mail-managed.test.ts` (domain and MCP) and `mail-views.test.ts`: the rule, revisions and access.

## Remaining

- [ ] After deployment: revise the open decision that Cooper pointed out so it offers the reminder.
