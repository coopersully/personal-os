---
name: linear-views
description: Shows read-only Nohmi Linear tables with status counts and PR links. Use only for explicit Linear requests about bugs, my tasks, assigned backlog or current sprint and cycle progress, or a direct linear-views invocation.
argument-hint: "(bugs | mine | cycle) [status]"
---

# Nohmi Linear views

Use this view only when the user requests Linear or invokes `linear-views` directly.
Generic requests for tasks, bugs or progress stay with the requested source or repository
checklist. A Linear link in a checklist is not permission to query or sync it.

Choose `bugs`, `mine` or `cycle` from `$ARGUMENTS` or the request. Ask which view if unclear
before any lookup. Keep views read-only. Only an explicit Linear sync request belongs to
`linear-work-sync`. Use `linear-janitor` for a requested Linear hygiene sweep across efforts.
Several PR links on one issue are valid and do not trigger either workflow.

Follow [linear-context](../linear-context/SKILL.md) and its workspace conventions. Verify the
nohmi workspace, NOH team and unique live Nohmi Project before reading issues. Stop on missing
or ambiguous scope. Restrict every issue query to that project ID and verify membership.
Resolve live statuses, labels and the current user. Treat the entire trailing argument as one
status name or category. For an invalid filter, list live choices and stop.

Fetch every page, including completed work when needed. Count each issue ID once. Retrieve
missing details and structured PR attachments before reporting. If a page or required field cannot
be retrieved, identify the gap and withhold affected totals. Never treat a failed lookup as empty.

## Views

For `bugs` and `mine` only, exclude completed, canceled and duplicate issues unless a status
was requested. An explicit status replaces that default.

- **bugs** — Scan all eligible project issues, including those without the live Bug label.
  Check full descriptions when titles and labels are insufficient. Include Bug issues and,
  only when no type label exists, clearly marked fallback matches based on title or description.
  Area labels alone still qualify for fallback. Sort by native priority (Urgent first, No priority
  last), then oldest first. Show issue, status, priority and assignee.
- **mine** — Match the current user's assignee ID. Group by status and show issue, priority,
  labels and cycle.
- **cycle** — Resolve the team's active cycle. If none exists, report `No current Linear cycle exists`
  and stop. Report ambiguous cycles without choosing one. Never substitute a past cycle.
  For the full project cycle **before any status filter**,
  report team, cycle name, dates, completed / total, percentage (`N/A` for zero issues), started
  count and sum of known estimates (— if all are missing). Count zero estimates and flag missing ones.
  Use the live completed category. Include all rows by default, started first, then unstarted, then
  completed, retaining any remaining statuses. Show assignee, issue, status, priority and estimate.
  A status request narrows only the table and its counts.

Name the project, give the displayed total and counts by status, and say when no rows match.
Link each issue by key and title. Include every structured PR link with its purpose in a PR column.
Only if none exists, mark a source URL as a fallback. Use `—` for unset fields.

Use the [local scenarios](references/scenarios.md) to check changes to these rules.
