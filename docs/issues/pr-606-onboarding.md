# Onboarding: nohmi first, then each missing agent

[PR #606 — Onboarding](https://github.com/coopersully/personal-os/pull/606) follows [PR #531 — Coordinator](https://github.com/coopersully/personal-os/pull/531). Markdown is the task record for this assignment, because Linear is at its issue limit (Cooper, December 9).

Source: [workspace agents §6](../specs/workspace-agents.md#6-setup), row 6 of [the issues table](../specs/workspace-agents-issues.md).

- [x] `GET /v1/today/setup` reports which registry agents have an active hourly automation.
- [x] Today setup asks for nohmi after the day, skips the question when nohmi is already added, and reports a failure with one Sonner error.
- [x] The finish screen offers one row per missing runnable agent (nohmi, Mail, Finances).
- [x] Focused tests: mobile briefing (147), coordinator and Today setup integration, api-client; tsc and biome clean.
- [ ] Main-chat offer message from nohmi, once the coordinator answers the main chat.
- [ ] Tasks and Calendar rows, once those agents exist (drafts only, never merged).
- [ ] Full candidate verification before merge.
