# Design research

[PR #544 — Design research](https://github.com/coopersully/personal-os/pull/544) targets main. This checklist tracks the work in Markdown.

## Acceptance

- [x] Link all nine essays once. Main already contains essays 2–9. Today spans the four workspaces.
- [x] Keep research advisory. The design README explicitly excludes essays from the contract.
- [x] Qualify Undo in the principles, index and essay. Require approval before irreversible effects.
- [x] Check the essay against Icon, Stripe’s event page, Nielsen’s notes and Fortune. Attribute quotes to the text actually consulted.
- [x] Address the two original review findings in the existing PR and review the integrated diff.
- [ ] Require successful full source verification, compatible metadata and independent acceptance before merge.

## Sources and regression checks

Use the [series index](../design/research/README.md), [essay sources](../design/research/inevitability-and-care.md#sources),
[feedback rules](../design/feedback.md) and [workspace definitions](../product/workspaces.md).

| Check | Expected and observed result |
| --- | --- |
| Compare written links with sibling essays by filename and count | Nine unique matches. The original 1/9 index and a duplicate replacing a different essay both failed. |
| Trace an archive, failed restoration and delivered mail through the essay | Undo depends on restoration. Failure keeps the real state visible. The essay proposes a send record and correction. Discarding a draft cannot recall mail. |
| Resolve relative links and fragments in the five changed documents | 52 local links and 16 heading fragments resolved. |
| Check source attribution | Two quotations match Nielsen’s notes. His account of the cable and Fortune’s reporting are paraphrased. The opening quote matches Icon. |
| Run `git diff --cached --check origin/main` and `bash .codex/scripts/check.sh` | Both passed. Biome selected zero Markdown files, so formatting was reviewed manually. |
| Run `.codex/scripts/check-pr-body.sh` with the proposed body | Failed because the Task row requires a Linear issue URL. This assignment uses Markdown. |

## December 12 compatibility check

- [x] Ran the parser from [PR #555 — Docs hub](https://github.com/coopersully/personal-os/pull/555)
  at `56b8d545` against the nine local essays in memory. All nine had a title, summary,
  series number and source. The README mapped to the research shelf. Sibling links used
  the site when listed and GitHub otherwise. A duplicate slug was rejected.
  The hub’s publication list remains empty. A written essay does not imply public approval.
- [x] Ran eight selected Vitest cases in mobile Mail’s `mail.test.tsx` and `drafts.test.tsx`
  with one worker. All eight passed, 204 unselected. Cases covered the Gmail ten-second
  action, changed sessions, iCloud, mixed selection, recap conflicts, uncertain sends,
  duplicate prevention and draft discard. These are component tests with mocked services.
- [x] Distinguished mobile inbox behavior from proposed Today recovery. No live provider,
  device or public release was tested.

## Remaining dependencies

The [PR checks](https://github.com/coopersully/personal-os/pull/544/checks) own the latest hosted result.
The checklist path falls outside the prose allowlist. Full verification applies even though runtime code is unchanged.
At `8f6ac3b3`, hosted source verification passed and the required Work map check failed.
[PR #575 — Markdown tracking](https://github.com/coopersully/personal-os/pull/575) owns that dependency.
The revised head still needs its own checks. The recorded interview was not transcribed independently.
