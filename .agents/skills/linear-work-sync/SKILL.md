---
name: linear-work-sync
description: Sync a nohmi effort to Linear only when explicitly requested. Group related work under one issue.
---

# Optional Linear sync

[Markdown tracking](../../../docs/engineering/work-context.md) is the default. Implementation,
PR publication and merge do not invoke Linear. A request for a plan or audit is read-only.

1. Read [linear-context](../linear-context/SKILL.md). Confirm the requested scope and
   write authority. Verify the unique live Nohmi Project before each mutation.
2. Read the effort's checklist and linked PRs. Search by exact URL/key, PR links, branch,
   outcome and acceptance criteria. Check completed work before proposing a new issue.
3. Reuse the best matching issue. Prefer one issue for the whole effort, even across related
   PRs, platforms and phases. Keep dependencies, fixes, testing and release checks in its
   checklist. Split only for genuinely independent ownership or acceptance. Never create an
   umbrella plus a ticket for each step. See [examples](references/change-list.md).
4. When authorized, update only high-confidence matches. Create directly in Nohmi only for
   a distinct missing outcome. If the match is ambiguous, capacity is exhausted or the batch
   would create more than ten issues, stop those writes and report the proposed grouping.
   Do not merge, delete, reassign or close records just to save space.
5. Link all direct PRs to the shared issue using structured links. Add only missing links.
   Preserve owners, priorities, existing milestones and cycles. Follow the live status and
   label rules. Keep the issue open until the entire effort meets its acceptance criteria.
6. Re-read changed records and report grouped, reused, created, skipped and unresolved work.
   Append sanitized evidence to `.context/linear-work-sync/YYYY-MM-DD.jsonl`. Reconcile
   partial writes before retrying. Continue repository work from Markdown if sync fails.

Check [pressure scenarios](references/pressure-scenarios.md) when changing this skill.
