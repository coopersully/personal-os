# Workspace agents: issues

**Status:** Open. Linear's issue limit is full, so the slices of
[workspace agents](workspace-agents.md) are tracked here (Cooper, December 9). Each row moves to
Linear when there is room. The closest live issue is
[NOH-132](https://linear.app/nohmi/issue/NOH-132/manage-mail) (Manage Mail), whose host the
other agents now share.

| # | Issue | PR | State |
| --- | --- | --- | --- |
| 1 | Spec: one hourly agent per workspace plus the coordinator, and who owns what | #525 | Ready |
| 2 | One registry of agents; automation hosts recognized from it | #527 | Merged |
| 3 | One shared host service; Mail moves onto it with no behavior change | #528 | Merged |
| 4a | Shared channel carries author, record links and agent posts | #529 | Merged; migration 0226 |
| 4b | Every Finance chat message also lands in the Finance channel; history copied | #530 | Merged; migration 0227 |
| 4d | Mail on process_workspace_chat and the shared loader | #615 | Ready for review |
| 5 | Coordinator registers, loads hourly instructions, ranks Today | #531 | Merged |
| 6 | Coordinator in first-run onboarding, offering each workspace agent | #606 | Merged |
| 7 | Finance instructions as steps behind the shared loader; the person turns steps off, rewords or adds them | #607, #614 | Merged: steps split (#607); editable steps on iPhone, API and MCP (#614); loader move next |
| 8 | Tasks agent with close-out by evidence and Undo | [branch `claude/automations-tasks`](../issues/pr-tasks-agent.md) | Merged (#641); migration 0237 (journal idx 47) |
| 9 | Calendar agent: events from agreed times in Mail, conflicts across events, tasks and Mail | [branch `claude/automations-calendar`](../issues/pr-calendar-agent.md) | Merged (#633); migration 0230 (journal idx 35); pack v2 reads Tasks' Sunday picks (slice 8) |
| 4c | Retire Finance's own chat tables (turns, batches, read marks, case links) | #632, #642, [branch `claude/automations-finledger`](../issues/pr-finance-chat-retire.md) | #632 merged (outbox, 0229). Branch: channel is the message store, readers and writers moved, migration 0238 (journal idx 48). Contract drop of the archive is gated on production evidence |
