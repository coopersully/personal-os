---
name: linear-context
description: Use when working with Nohmi Linear issues, projects, cycles, PR links, labels, statuses, comments, or Linear read/write tools.
---

# Nohmi Linear Context

Use only when Linear is requested. [Markdown](../../../docs/engineering/work-context.md)
owns delivery tracking. No Linear read, write or backlink is a PR or merge prerequisite.
Before accessing Linear read [workspace conventions](references/workspace-conventions.md).

## Operating rules

- Treat this repository as Nohmi-only. Repository-scoped reads filter to the unique live `Nohmi`
  Project, and repository-derived writes may not target another Project or an unprojected issue.
- Resolve teams, statuses, labels, users, projects, and cycles with live Linear tools. Never guess
  identifiers or assume the checked-in snapshot is current.
- Prefer a confident existing issue over a duplicate. If multiple issues plausibly match, report the
  ambiguity and do not write.
- When authorized to sync, use one issue per larger effort. Group related PRs, steps and
  acceptance checks. Split only when ownership or acceptance is independent.
- Preserve the current human assignee unless the user requests a change. Do not assign work to an
  agent account merely because an agent performs the implementation.
- Select and verify the dedicated `nohmi` workspace first. Every repository issue must belong to the
  unique live `Nohmi` Project. A missing or ambiguous Nohmi Project blocks repository-derived writes.
  Cycles remain optional.
- For write runs, append a sanitized audit record under `.context/linear-*` containing the source,
  issue IDs, changes, skipped ambiguities, and tool failures.
