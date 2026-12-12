# nohmi contributor instructions

Read [AGENTS.md](../AGENTS.md) before changing this repository. It is the source of truth for the local environment, lifecycle actions, and required verification.

## Working conventions

- Keep one coherent outcome per pull request. Do not stage or discard unrelated working-tree changes.
- Use the checked-in `pnpm env:*` lifecycle actions; do not start ad hoc background services.
- Read the nearest product, architecture, design, and engineering documentation before changing a domain contract.
- Follow docs/engineering/delivery-verification.md for focused checks and frozen candidate verification.
- Keep current documentation, tests, work records, and PR descriptions aligned with the delivered behavior.
- Never add credentials, provider payloads, personally identifiable data, private reasoning, or local-machine details to source, docs, issues, or PRs.

## Workflow skills

The routing guide is [docs/engineering/contributor-agent-workflows.md](../docs/engineering/contributor-agent-workflows.md). Use the narrowest matching skill under `.agents/skills`:

- knowledge and product planning before creating delivery work;
- architecture, database, frontend, MCP, and testing skills for implementation;
- QA for browser-facing acceptance;
- [work context](../docs/engineering/work-context.md) for tracking and the PR skills for review and maintenance.

A request to plan, inspect, or draft alone grants no implementation or GitHub write authority. Follow AGENTS.md and the tracking lifecycle for the scope of authorized updates.
