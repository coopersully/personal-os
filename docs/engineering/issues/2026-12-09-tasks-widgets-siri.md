# Tasks widgets and Siri issues, December 9, 2026

These are the issues for the Tasks widgets and Siri stack (#499, #508). They are kept here while the
nohmi Linear workspace is at the free-plan issue limit. When the limit lifts, file each unfiled one
in the Nohmi project with the `Workspace/Tasks` and `Feature` labels and move its PR link to it.
Plan: [Tasks widgets and Siri](https://claude.ai/artifact/AvLfEv8Jzboqd5cLGRu2ii), approved by
Cooper on December 7. Tasks pull requests stay unmerged drafts for now (Cooper, December 6).

## Already filed

| Issue | PR | Delivers |
| --- | --- | --- |
| [NOH-186](https://linear.app/nohmi/issue/NOH-186) | #499 | Mac Tasks widget as one checklist that clears |

#508 is linked on NOH-186 until its own issue below can be filed.

## To file

### Tasks: iPhone "today" checklist widget with check-off (#508)

- **Delivers:** small and medium "today" widgets in the one shared iPhone widget target from #500,
  with no second target, App Group or plugin.
- **Acceptance criteria:**
  - Tasks and reminders show as one list: items due today first in time order, then earlier
    unfinished items.
  - The header reads "today" and "N left". An empty list reads "clear for today". Overflow reads
    "N more".
  - No red overdue styling. Only a task whose deadline has passed gets a small "late" label;
    reminders never do.
  - Tapping a circle completes the item with no confirmation. Undo lives in the app.
  - Tapping a row opens that item. Tapping the header opens today's list.
  - While the phone is locked the widget shows the last saved list without check circles. Signed
    out, it asks the person to sign in.
  - The ordering and "late" rule is unit tested and matches the Mac widget (#499).
- **Verified:** `swift test --filter TodayChecklistTests` (8 passed); a Debug simulator build of the
  app with the widget; `biome check`.
- **Not verified:** no widget placed or screenshotted, not run on a device or against a live
  server. The widget refreshes about every 30 minutes; the app does not refresh it right after a
  task edit.

## Follow-ups not built

In the plan's build order, each as its own stacked draft:

- Lock Screen widgets that hide task titles.
- Siri and Shortcuts: "what's left today in nohmi" and "complete (task) in nohmi". Adding a task
  goes through the app-wide "add to nohmi" phrase, because Apple allows 10 App Shortcuts per app.
- A "new task" control.
- A Mac menu bar item, after the iPhone widgets.
- A week-plan widget, after Sunday planning (NOH-185).

Decided against for the first version: a Live Activity and an Apple Watch app.
