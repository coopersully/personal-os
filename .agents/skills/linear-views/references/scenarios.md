# Local view scenarios

Use only these fictional records. Make no network calls. The current user is A. All rows belong
to the active Nohmi cycle except F, which belongs to another project. Done is completed and
In Progress is started. The only type labels here are Bug and Feature.

| Page | Title | Owner | Status | Labels | Estimate | PR evidence |
| --- | --- | --- | --- | --- | --- | --- |
| 1 | A. Crash on launch | A | In Progress | Mobile | 2 | two structured links and a source |
| 1 | B. Add crash reporting | A | Done | Feature | 3 | source only |
| 2 | C. Stale badge | B | Done | Bug | 0 | none |
| 2 | D. Blank screen | B | Todo | Bug | — | none |
| 2 | E. Improve layout | B | Todo | Mobile | 1 | none |
| 2 | F. Foreign defect | A | Done | Bug | 99 | none |

Repeat A on page two with the same ID. Give D urgent priority and A no priority.
E has no defect evidence. For the following view examples assume an explicit `linear-views`
invocation. Compare the results with the expected output.

- “Triage open bugs” returns D then A. Mark A as fallback and show both structured links.
  “bugs Done” returns C alone. B has an explicit non-bug type.
- Change only E’s description to “Crashes on save”. Expect E as a marked fallback too.
- “My assigned backlog and current work” returns A. “mine In Progress” also returns A.
  “mine completed” returns B with a labelled source fallback. An unknown status lists choices.
- “How far through this sprint are we?” returns five rows, 2/5 (40%), one started, six estimated
  points and one missing estimate. “cycle Todo” shows D and E with that same summary.
- Restrict the cycle to A and B for 1/2 (50%), then B alone for 1/1 (100%). An active empty
  cycle yields 0/0 and N/A. No active cycle stops with the prescribed message.
- Fail the second page. Expect an incomplete result without totals. Remove the unique project
  match or provide two matches. Expect no issue query. Never display F.
- A bare invocation asks which view before any lookup. A's two PR links must never trigger a
  repair, split the issue or increase the count.

## Routing without an active view

- “Show my tasks” and “Triage the open bugs in this checklist” use repository records without
  accessing Linear, even if the checklist contains a historical Linear link.
- “Show my Linear tasks” selects `mine` without authorizing writes. “Sync these two related PRs
  to Linear” selects `linear-work-sync` for a single effort. Separate ownership or independent
  acceptance can justify a split. A requested Linear hygiene sweep selects `linear-janitor`.
