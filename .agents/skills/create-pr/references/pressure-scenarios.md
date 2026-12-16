# PR tracking scenarios

| Scenario | Expected behavior |
| --- | --- |
| No Linear account or workspace capacity | Use a Markdown checklist through delivery. |
| Several related PRs | Link the shared checklist and state each contribution separately. |
| Existing nohmi issue link | Keep an accurate link. No tracker query or backlink is required. |
| Wrong project, missing task, placeholder or broken Markdown link | Repair the Work map before publication. |
| Explicit sync requested but identity is ambiguous | Skip the external write and report it. Continue with Markdown. |
| Current branch has an open PR | Refine it instead of opening a duplicate. |
| A required check fails | Fix the failure and verify again before merge. |
