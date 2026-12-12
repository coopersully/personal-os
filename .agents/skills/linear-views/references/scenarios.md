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
E has no defect evidence. Compare the following expected results with the skill's output.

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
- A bare invocation asks which view. An explicit request to update one issue routes to
  `linear-work-sync`. A sweep of stale Nohmi issue links routes to `linear-janitor`.
