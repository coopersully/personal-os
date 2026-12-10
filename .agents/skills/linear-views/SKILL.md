---
name: linear-views
description: Shows read-only views of Nohmi Linear work - open bugs, issues assigned to the current user, or the active cycle - as sorted tables with structured PR links. Use when Cooper asks about Nohmi bugs or defects, "my tasks" or current work, or sprint and cycle progress.
argument-hint: "bugs | mine | cycle [status]"
---

# Nohmi Linear views

Read [linear-context](../linear-context/SKILL.md) and its workspace conventions first. Resolve the
unique live `Nohmi` Project, teams, statuses, labels and users from live Linear, fetch only that
Project's issues, and paginate to completion. If the Project is missing or ambiguous, report the gap
instead of falling back to a workspace-wide view. These views are read-only.

Pick the view from `$ARGUMENTS` or the request. A trailing argument is a live status name or
category; if it is invalid, list the valid values. Without one, exclude completed, canceled and
duplicate issues.

| View | Selection | Columns | Order |
| --- | --- | --- | --- |
| `bugs` | Live `Bug` label; title/description evidence only as a labelled fallback for unlabelled issues | Issue, Status, Priority, Assignee, PR | Priority (`Urgent` → `No priority`), then oldest |
| `mine` | Assigned to the current user | Issue, Status, Priority, Labels, Cycle, PR | Grouped by status |
| `cycle` | Issues in the team's active cycle | Assignee, Issue, Status, Priority, Estimate, PR | Started, unstarted, then completed |

For `cycle`, Nohmi usually has no active cycle: report `No current Linear cycle exists` and stop
rather than substituting stale data. When a cycle exists, lead with its name, dates and progress
(completed / total, `N/A` for zero).

Show each structured PR link inline. When only a source URL exists, label it as a fallback; it is
not a Linear backlink. Use `—` for unset fields, give counts by status, and say clearly when nothing
matches. Changing an issue from these views needs an explicit request and goes through
`linear-work-sync`; never create labels or statuses.
