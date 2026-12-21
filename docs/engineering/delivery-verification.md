# Delivery verification

Ship one frozen candidate with complete evidence. Use [verification efficiency](verification-efficiency.md)
for focused iteration and [acceptance](acceptance-contract.md) for review/production gates. This contract applies to ship-it and its
create-pr, catchup, review-remediation, and network callers. Focused checks run during implementation;
selected verification runs after review findings converge. A full run against a changing checkout is
not acceptance evidence. Stage and commit the candidate before starting it; keep external metadata
and private evidence outside the source tree.

Draft publication and early review require focused evidence, not a separate full run. This sequencing
applies to ordinary contributions as well as handoff/network callers; see the
[development handbook](development-handbook.md). Complete readiness requires the verification scope
below plus independent review, live metadata/security/protection gates and issue-specific acceptance.
A successful selected job alone never establishes readiness.

## Delivery targets and protected merge

Measure elapsed time from ready candidate to merge, including queues and review. Target under
five minutes for normal features, three for small UI edits and one for prose. Never treat a
timeout as success. Before rollout, the last 20 successful PR CI runs had a 58 minute median
from creation to completion including queues. Measure CI duration separately from merge latency.

Protect main for administrators too. Require pull requests, resolved conversations, linear
history and `CI required` from GitHub Actions (15368). Block deletion and force pushes. Set
required approvals to zero and strict branch updates off. Keep independent review and the
serialized final head/base check. A nonparticipating writer can still advance the base between
inspection and merge. Verify the actual push before production. Existing authority covers
ordinary protected merges, with no additional prompt.

## Git-verified feature scope

The classifier accepts regular additions and edits in explicitly tested mobile and web
feature directories and selected API files, optionally with repository prose. The
`featurePlan` function in `.github/scripts/ci-scope.mjs` owns the mapping. A canonical feature
scope sets only repo and node true with an empty changed_packages array. Require classification,
repository contracts, lint, affected package types, feature Vitest suites including the mapped
API tests, source verification and the protected gate. Use readiness mode `feature`. Never
substitute path-based iteration plans. Unselected jobs and scheduled runs do not block a PR.

Use full verification for migrations, authentication, financial logic, security, external
effects, release infrastructure, dependencies, unknown or ambiguous changes. Path classification
cannot identify sensitive behavior inside ordinary feature files. Review the actual change
and apply `ci:full` before pushing when risk exceeds the mapping. A label alone does not
start CI. Do not accept narrow evidence for a change requiring escalation.

## Main and background checks

The production controller consumes successful exact-main push CI. Focused pushes additionally
build the API, exercise its health integration, export the production-mode web bundle with
fixture configuration and check nginx delivery. The controller still builds with live configuration
and verifies health. A scheduled full run once a day covers global coverage, both browser
matrices and native builds. CodeQL scans JavaScript/TypeScript, Actions and Python on each pull
request; Swift and Rust are scanned on pushes to `main` that touch them and weekly
(`.github/workflows/codeql.yml`). Pull requests defer both matrices to the push to `main`; see the
merge lane below. Scheduled runs cannot deploy. GitHub Actions failure notifications
go to subscribed maintainers. The delivery owner checks the failing job, alerts the responsible
agent with its run URL, prioritizes repair and verifies recovery on main. A failed scheduled
run escalates later pushes to full checks until the next successful scheduled result.
Missing or unsuccessful prior push evidence also forces full verification. A failure discovered
after deployment cannot undo that deployment. Follow existing production recovery procedures.

The classification and final jobs read bounded recent CI history using the read-only Actions token,
GitHub API over HTTPS and two 15 second calls per job. Missing access, timeouts and history gaps
for the previous commit select full checks or fail final scoped validation. Rerun the entire
push after a final guard failure. New installations can have no scheduled history.
Scheduled runners can be delayed. Check actual run timestamps and conclusions before claiming
regression coverage. To revert, restore the prior workflow and classifier together through a
reviewed full-scope PR, keeping branch protection and exact-main checks active.

## Git-verified prose-only scope

Prose scope requires a nonempty diff containing regular non-executable Markdown
additions/modifications in the classifier's explicit repository-prose allowlist: root README,
AGENTS and CONTRIBUTING; docs issues/engineering/architecture/design/product Markdown except the generated
workspace-agent-tools dictionary; skill SKILL.md and direct references/*.md. Published app skills,
script fixtures, generated/runtime inputs, other extensions and unknown paths are not prose scope.
New transitive consumers require revisiting this allowlist, not silently treating their input as prose.

Run `node .github/scripts/ci-scope.mjs --base <base-sha> --head <head-sha> --json` against the
actual frozen checkout. The classifier inspects the complete Git diff, file modes and base ancestry.
Missing/malformed/unavailable evidence, mixed/global changes, renames, deletions, symlinks and mode
changes select full scope. Plain path lists are iteration advice and cannot authorize an exemption.
CI uses this same classifier; its strict aggregate requires every declared dependency and actual
success for every selected job. Only unselected jobs may skip. `ci:full` still forces all jobs.

On supported branch pushes, CI uses `--github-push` to read the GitHub-generated event file and
bind its repository name/ID, branch ref and immutable after SHA to the GitHub runtime context,
workspace and actual checked-out HEAD. The event's before SHA must be an available ancestor.
It classifies that entire before-to-after range; it never
substitutes `HEAD~1`, a merge base or a payload filename list. Missing, zero, malformed, mismatched
or unavailable identity/history, new/deleted branches, forced updates and unsupported events stay
full scope. The existing PR base/head path and strict selected-job inventory are unchanged.

Push classification uses GitHub event data and local Git. The production guard can only widen verification. Payload input is a descriptor-verified regular file, read nonblocking and
bounded to 1 MiB; uncertain, oversized or malformed payloads select full scope without logging
payload excerpts. The checked-out HEAD lookup is bounded to 15 seconds within the existing
five-minute classification job. Caller-supplied local JSON/context is not authentication: actual
hosted event provenance, resulting scope and selected success remain rollout evidence. Push runs
still skip PR-only source receipt steps and have no PR metadata requirement; downstream release
controllers retain their existing policies. Narrow push classification alone claims no deployment
or measured time/billing savings.

For `prose_only: true`, Repository contracts (including classifier/evaluator regressions and
repository prose contracts), Classify changes and Source verification must succeed in the same
current-head/base source workflow run/attempt. Preserve separate metadata, security, review,
provider and protected-merge gates. Record the full classifier JSON, workflow revision and provider
run identity; use readiness `verification.mode: "prose"` as described in its state reference. The
evaluator recomputes scope from Git at the actual candidate checkout and requires those source jobs
from that recorded attempt. Inspect the source run's PR/head/base association; offline validation
cannot authenticate provider receipts. An unavailable checkout/Node/Git blocks narrow acceptance.
No application compilation, coverage, browser/native run or duplicate local full verifier is required
for this proven scope. Content/link review and applicable instruction adoption remain required.

Every candidate outside the prose and feature scopes requires complete local or equivalent hosted verification below.
This includes classifier/workflow/evaluator/dependency/configuration changes, tool scripts, and
changes whose transitive impact is uncertain. The CI/enforcement change introducing this exception
must itself pass full verification; its later prose consumer must prove the narrow hosted path.

## Verification equivalence

`pnpm verify` remains the complete local verifier. For shipping, current-candidate hosted CI can
satisfy equivalent stages without a duplicate local full run. Record the exact head, base/integration
context, workflow revision, provider, run/attempt, command/configuration, result, and source URL.
Compare the workflow against the candidate's verifier inputs; check names alone are insufficient.

| Local stage | Hosted equivalent |
| --- | --- |
| `pnpm check:repo` | Repository contracts |
| `pnpm lint` | Lint and format |
| `pnpm check:node` (types, coverage, builds) | Node quality, which cannot succeed unless all eight Node tests shards, Node types and Node build did |
| `pnpm test:e2e` | All six Browser acceptance shards for **each** of desktop-chromium and mobile-chromium |

Every row must name distinct stage jobs, include every matrix member, and be successful for hosted full equivalence, even if scoped CI omitted
an unaffected stage. Omission is not evidence: if any core hosted stage is missing, use the
complete local verifier. Native/platform, live-provider, and issue-specific acceptance remain
additional requirements when relevant. Preserve all coverage floors, assertions, and required checks.

A local failure must be diagnosed before hosted evidence can replace its result. Record the trigger,
failure classification, source evidence, and focused reproduction/recovery result. A changed assertion
or unexplained failure is not an environment diagnosis. If the defect is real, fix and reverify the
new candidate. If isolated reproduction passes and evidence establishes runner contention, use
successful equivalent hosted gates; do not keep rerunning the whole local suite to obtain lucky green.

## Opt in to complete hosted verification

Apply the repository label `ci:full` to the PR before its next genuine opened, reopened,
ready-for-review or synchronize event (normally the final source or catchup push). CI reads the label from that PR
event payload and selects full scope: repository contracts, lint, Node quality, both browser
projects and the existing macOS/Windows native matrix. The normal PR merge checkout,
head/base association, read-only permissions, source aggregate and metadata gate remain unchanged.
Other PRs retain their classified scope.

Adding or removing a label alone starts no workflow, cancels no source run and supplies no evidence.
Do not create empty commits or close/reopen a PR solely to trigger CI. A retry retains its original
event payload: labeling an already frozen candidate and rerunning an earlier unlabeled event does
not opt it in. Use the complete local verifier when there is no genuine next candidate event.
Labels are operator-managed; CI neither creates nor applies them. Removing the label affects only
future genuine PR events and never cancels an existing full run.

A full-scope configuration is not successful execution. Collect every distinct successful job,
matrix member and exact candidate identity required above, then check the normal metadata gate.
Browser jobs allow 50 minutes including dependency downloads and artifact retention, with browser execution separately
bounded to 30 minutes. Metadata uses [one bounded source observation](#ci-metadata-isolation)
and releases its runner while source jobs are pending. Individual test timeouts and
assertions remain unchanged. Synthetic duplicate-confirmation review retains its two explicitly
named dialog PNGs and a numeric layout/scroll/viewport receipt as attempt/project/shard-bound
artifacts for seven days, including on successful runs, so acceptance can inspect counts,
consequence text and fixed heading/footer geometry. These use the
existing artifact authority and add a separately bounded two-minute upload; no inbox or live
provider content is captured.

Hosted capacity, permissions, provider outages and native dependencies can still block delivery.
Existing failure diagnosis and bounded retry rules continue to apply; a failed metadata gate after
source recovery needs the documented metadata rerun, not a PR-body edit.

## Bounded browser failure diagnostics

The browser matrix preserves the original test command, both projects and six shards, one worker,
configured single retry, 45-second case deadline and 30-minute test-step deadline. Existing Playwright
`retain-on-failure` traces and `only-on-failure` screenshots can remain after a retry succeeds.
Collection and upload therefore run independently of the terminal test-step result. No extra test,
retry, reporter, report regeneration or intentional full-suite failure supplies diagnostics.

Prepare binds a new runner-owned directory to the actual checkout/workflow/run attempt and matrix
member before installation. The one-minute collector reads only existing `test-results` attachments:
`trace.zip`, `test-failed-N.png` and `error-context.md` below a case directory. It rejects stale,
linked, special, changed, unsafe-path and over-budget input; Linux reads are anchored to opened
directory descriptors. It copies accepted bytes into exclusive staged files and publishes the
manifest last. The uploader sees only that staging directory, never raw `test-results` or the HTML
report tree. Prepare markers and pending files are outside the upload directory. Hidden files,
storage-state files, videos, environment dumps and arbitrary workspace files are excluded.

Fixed budgets are 64 MiB per trace ZIP, 8 MiB per PNG, 1 MiB per context file, 128 MiB accepted
attachments per matrix job, 64 files and a 64 KiB manifest. Traversal stops at 512 entries (exhaustion
is an explicit gap), four directory levels and 512-character relative paths. A rejected file is
excluded whole; no truncated trace is represented as usable. Signature/UTF-8 checks are only format
screening, not validation or sanitization of a trace's internal contents. These policy limits are
not a claim that an unavailable historical trace fits. Consumers bound the downloaded archive to
140 MiB, enforce the corresponding member/expanded bounds before extraction, and safely inspect
nested trace ZIPs without executing embedded content.

The seven-day artifact is named
`browser-diagnostics-<run-id>-<run-attempt>-<project>-<shard>`. Its manifest records actual checkout
and workflow SHA/file hash, repository/event, PR head/base where applicable, matrix/job identity,
prepare/collect time, original test-step outcome, per-file paths/bytes/SHA-256 and explicit gaps.
The source receipt is an unvalidated correlation reference: acceptance independently binds it to
the API run/attempt/job and tested merge. Workflow run attempt is not Playwright retry index.
Absent structured test identity/retry metadata stays `not-recorded`; directory names do not prove
that identity or the original body/cleanup outcome.

No emitted attachment produces a manifest-only result. This is observed absence, not proof that
every test passed first try, that reporting occurred, or that an earlier body failure did not exist.
The original test step's exit remains authoritative; successful diagnostics never clear a failed
source step. Diagnostic rejection or upload failure remains visible and may fail the job even if
the source step passed. Upload requires the collector's explicit ready output, including on a
nonzero collection result with a safely published incomplete manifest. A failed preparation,
unsafe staging, cancellation, job deadline or runner loss can prevent any artifact.

### Browser content and audience boundary

Raw traces are **not sanitized**. They can contain fixture sessions, DOM snapshots, network
headers/bodies and source files. The current repository is public; signed-in users with repository
read access can [download Actions artifacts](https://docs.github.com/en/actions/how-tos/manage-workflow-runs/download-workflow-artifacts). Seven-day expiry is retention, not private access
control. Keep raw artifact contents out of issue comments and public PR prose; report only bounded
sanitized identity/count/hash/gap metadata there.

The reviewed browser workflow declares `local-e2e-fixtures`, supplies no provider secret inputs and
does not increase Actions permissions. The harness starts loopback services and a temporary
PostgreSQL database populated with QA fixtures. Its child processes inherit their environment;
those static facts alone do not prove that every trace is free of production credentials or
provider data. The collector requires that declared context but does not claim to attest it or
redact payloads. Before publishing a retention change, the owner must establish the actual CI
fixture/environment and artifact audience boundary and review representative fixture content.
Production sessions/provider secrets are outside this capture contract. An unestablished boundary
is a publication gap, not a reason to broaden capture or silently claim sanitization.

Focused synthetic fixtures cover retry-success retention, sticky original failures, absence,
unsafe/stale/oversized input and workflow gating. They do not replace genuine hosted upload and
once-downloaded artifact identity/digest/retention/content evidence. Verify seven-day service
expiry and creation against the actual successful upload interval, not an assumed exact start.
A clean run can prove empty-manifest transport only; actual retry-trace delivery needs a naturally
observed failed attempt. This CI-only change cannot recover a missing historical trace, explain an
unobserved Finance timeout, or waive a consuming workstream's incident acceptance. Finance owns
its test/body/cleanup repairs; the consuming workstream retains its acceptance decision.

## Bounded Node coverage diagnostics

Node quality prepares an attempt-owned marker before install and the coverage merge, then always
attempts collection without changing exit handling, coverage floors or report-on-test-failure
behavior. Hosted tests run as shards whose raw coverage it merges; see
[verification efficiency](verification-efficiency.md). The JSON reporter adds exact per-file Istanbul
maps and counters alongside the existing reporters. Completed reporters run before threshold
checking; failing tests with `reportOnFailure=false`, or earlier failures, can leave no reports.
Absence produces a truthful manifest, never regenerated reports, rounded or zero-filled counters,
or a guessed type/test failure stage.

The seven-day `node-coverage-<run>-<attempt>-<job>` artifact allowlists only `manifest.json`,
`coverage-summary.json` and `coverage-final.json`. Accepted report files are unchanged bytes with
SHA-256 digests. The summary is limited to 1 MiB, the detailed map to 64 MiB and accepted reports
to 65 MiB combined; the manifest is at most 64 KiB. These are fixed design budgets, not a claim
that the current complete report fits or has measured headroom. The earlier 20 MiB cap rejected
a genuine detailed report; future source runs must establish actual accepted size and schema.
Artifact consumers cap the downloaded archive at 70 MiB and enforce the same member and expanded
total limits before extraction or parsing. A compressed archive never waives an expanded bound.
The collector rejects unsafe directories, symlinks, non-regular/hard-linked files, stale output,
malformed or unexpected coverage structures, external paths, embedded source maps and oversized
files. No workspace glob, HTML, source-rendered output, raw V8 temporary data, environment, event,
credential or stdout dump is uploaded. Whole rejected files are omitted rather than truncated;
the manifest records the gap and diagnostic failures remain visible. A `file_limit` rejection
includes `observedBytes` from the opened regular file's size before allocation or reading; it does
not claim a content hash. Other rejection reasons do not invent an observed size. Safe manifest-only
collection
can succeed while the original source step remains failed. Missing reports after Node success are
a diagnostic error. A failed preparation, cancelled runner or inability to safely stage a manifest
can leave no artifact; upload requires the collector's explicit ready signal.

The manifest binds actual checkout and workflow revisions, workflow file hash, repository, run,
attempt, job and known source-step outcomes. Outcomes do not supply numeric exit codes. A PR's
`source-candidate-<run>-<attempt>` name is a correlation reference only: the Node collector does not
fetch or validate that separate receipt. Push runs explicitly have no PR receipt. Diagnostic
artifacts never replace source-verification evidence; inspect actual provider identity, download,
content and digest on a genuine run before using them for diagnosis.

## Shared local capacity

`pnpm verify` enters `.codex/scripts/verification-runner.py` before expensive work. One verifier per
host/user holds an OS file lock at `~/.cache/nohmi/verification/verification.lock`, across repository
worktrees. Exit 75 means queued, not failed verification: persist the next trigger and retry after
release. The holder records PID/worktree/time. The child inherits the lock, so coordinator death
does not free a still-running child. Never delete the lock or kill another task to acquire it.
The OS releases ownership after all holders exit; stale text in the file is not a live claim.
Exit 78 means an uncommitted or changed candidate cannot supply acceptance evidence.

This guard coordinates updated callers only. Existing older worktrees and ad hoc `vitest`/Docker
runs do not join it. During rollout inventory active verifiers before admission; wait for existing
owners to finish. Do not claim host exclusivity while legacy runs remain active. Independent focused
checks may proceed when they do not contend for the constrained runner.

## Invalidation and recovery

| Change | Refresh |
| --- | --- |
| Source or verifier inputs change | Affected review plus verification/CI coverage for the new candidate |
| Base changes | Integration assessment, catchup when needed, and resulting candidate verification |
| PR title/body changes | Metadata/Work map validation only |
| Linear link/status changes | Tracker validation only |
| Approval or handled thread changes | Review disposition/approval gate only |
| Provider remains pending | No code or verification; wait on that provider record |

Allow one justified retry for a transient failure. A repeat needs a changed recovery condition,
such as isolated runner ownership, or an explicit blocker. Fingerprint by candidate, stage and root
cause, not test name: different timed-out assertions on an overloaded host are one incident.
Productive fixes are not limited by a pass count. A known failing candidate must not occupy the
runner while code is edited beneath it; stop only the owned run before edits.

## CI metadata isolation

`ci.yml` runs source checks on opened, reopened, ready-for-review, synchronize, and supported pushes.
Its aggregate is `Source verification`. The protected context is `CI required`, preserving the
existing protection name/provider. It requires both successful source verification of the exact
head and base, and a valid live PR Work map. Missing, pending, failed, or canceled source runs
cannot pass the gate.

Two workflows report that context. Branch protection requires the latest result from each
workflow that reported on the head commit to pass; a newer success from one does not override an
older failure from the other.

- The last job of the source run. It takes the aggregate's result from the same run and attempt,
  then checks that the live PR is still the candidate the event named and validates the live Work
  map. No runner waits for the run to finish, and no later lookup is needed to bind the result.
- `pr-metadata.yml`, on an edit or when a draft is marked ready. It reads the latest source run
  once through the shared observer. An edit never reruns or cancels source tests. Missing,
  pending or settling results fail promptly so a waiting job cannot occupy a runner needed by
  source CI. A failed or canceled source run still blocks the merge.

Both workflows use the original pull request event on retry. On `ready_for_review` only, the
source receipt includes `readyAt`, the event payload’s `pull_request.updated_at`. Ready metadata
requires that exact marker as well as the existing receipt, selected jobs, PR, integration and
live Work map checks. New draft receipts carry a draft marker even on a full run.
A ready PR cannot reuse that draft receipt through a quick edit that supersedes ready
metadata. Both live PR reads must match the metadata event’s draft state. Ordinary edits
can still use existing version 1 receipts and new non-draft receipts. Live PR update time
can change after an edit and is never used to identify a ready event.

A second ready transition can reuse the same commit. Before accepting an edit on a
non-draft PR, one GitHub GraphQL read checks the last three draft and ready transitions
against the same repository, PR, head and base. A ready receipt must identify the latest
transition unambiguously. A source run without that marker may qualify after a transition
only when the original run was created strictly later. Retrying an older run does not
advance its creation time. Missing or inconsistent history blocks the check. The observer
then rechecks the source attempt and the live PR and Work map.

The metadata job has a five-minute timeout including setup. GitHub API and artifact reads use
the workflow’s read-only token over HTTPS. One two-minute observer budget covers bounded retries
and one recollection if the PR or run changes. Each command has at most 15 seconds. The gate
does not sleep, dispatch work, change repository settings or write to the PR. Provider errors
and incomplete evidence fail the check. Use the Actions log for the redacted reason.

The gate job uses `always()` and makes every decision inside its script. Branch protection treats
a skipped required job as passing, so the job must fail, never skip, when the run was canceled,
failed, or took the draft fast lane. It has no step conditions and no write permission.

Recovery depends on which result failed:

- Ready starts both workflows. A metadata check that runs first will normally fail while
  source is pending. After the exact latest source run succeeds, the delivery owner verifies
  unchanged head and base, a valid live Work map and no newer metadata attempt. Retry only the
  latest applicable failed metadata run once with `gh run rerun <metadata-run-id> --failed`
  and verify both protected results. This also covers edits during a source run. If it still
  fails, inspect the failure before taking further action. Never edit the body to trigger CI.
- The source run's own gate failed because the Work map was invalid when the run finished. That
  run is a failed source run: a description edit alone cannot clear it. Fix the description, then
  rerun the whole source workflow or push. The classification job warns about an invalid Work map
  at the start of the run so this is visible before the tests are spent.
- A new push needs neither: checks belong to the commit.

A dispatched gate was tried and removed. GitHub does not evaluate job checks from
`workflow_dispatch` or `workflow_run` runs for a pull request's required status checks, so such a
gate reports success on the head commit without unblocking the merge. Only `pull_request`, `push`,
`pull_request_review`, `pull_request_target`, `deployment` and `deployment_status` runs count.

## Draft fast lane

A draft PR is still being iterated, so its source run defers the browser and desktop matrices.
Classification, repository contracts, lint and Node quality with its test shards and
build still run. The classifier
makes this decision from the PR event's draft flag and omits the two matrices from
`required_jobs`; no job carries its own draft condition. The canonical scope, its expected jobs and
the source receipt are unchanged, so the deferred matrices remain required for acceptance.

A fast-lane run does not report `Source verification`, and its `CI required` job fails with the
remedy below. It can therefore never satisfy the protected gate. A red `CI required` on a draft
means "not yet verified", not a defect: read the individual jobs for iteration feedback. A
description edit on such a draft fails the gate at once with the same remedy instead of waiting;
marking the PR ready reruns that metadata gate against the full source run. To obtain complete verification, mark the PR ready for review,
which starts a full source run, or apply `ci:full` before the next push. A prose-only draft defers
nothing and is verified as before. Pushes to `main` always run the full lane.

Marking a draft ready leaves two source runs on the same head: the fast-lane run with skipped
checks, and the full run. The gate uses the latest run. The readiness evaluator supersedes only
attempts of one run, so it reports those names as duplicated until the inventory records the
supersession as its state reference describes. A final push after marking ready, or `ci:full`
before the final draft push, leaves a single run and needs no supersession record.

The two deferred matrices are most of a full run's runner time, and draft pushes are frequent and
often superseded by the next push. Measure queue length, runner-minutes per run and elapsed time
before and after changing which jobs a draft runs.

## Merge lane

Cooper set a five-minute budget for pull request CI on December 14, 2026 (NOH-301): the
team merges every day and must not wait on acceptance matrices to do so. A ready pull request
therefore takes the merge lane. Classification, repository contracts, lint, and Node quality
with its eight test shards, type check and build run and must succeed. The browser and desktop
matrices, the web release candidate and the unsigned macOS package are deferred.

The deferred matrices run on the push to `main`, which always takes the full lane. Its
`Source verification` requires them, and the production controller consumes only successful
exact-main push CI, so nothing reaches production without browser and desktop acceptance. A
browser or desktop regression is found after merge, before deployment: fix it on `main` at once,
as for any failed main run. Apply `ci:full` before the next push to run both matrices on a pull
request whose risk calls for it: a large interface change, release infrastructure, or a fix for
a failed main run.

The classifier decides the lane from the PR event, as for the draft fast lane. Unlike that lane,
a merge-lane run reports `Source verification`, which requires every job the lane selected, and
its `CI required` gate accepts it. The canonical scope and its receipt are unchanged; the source
observer and the readiness evaluator read the lane from the receipt's `forceFull` value. Hosted
full equivalence in the table above still needs the browser rows, from a `ci:full` run or the
complete local verifier.

## Rollout and external evidence

Ship-it records its checked-in VERSION and the loaded policy revision in every checkpoint. Version
changes require re-reading the skill and this contract at a safe checkpoint, then re-auditing
candidate evidence. A merged instruction file does not update a running chat's memory or an old
worktree. Update the checkout and reload explicitly; never overwrite an active owner's local changes.

Fixture tests prove gate selection, lock contention, and checkpoint recovery. Hosted workflow runs
must additionally prove GitHub Actions read permission, source-run discovery, bounded waiting, and
required-check publication. Scheduler creation must be verified on its host; a checkpoint alone
cannot wake a chat. A provider outage, inaccessible fork run, or exhausted review quota can still
block delivery despite green local tests. Persist the exact gap and next trigger, never infer success.

## Ownership through production

The repository handoff skill owns delivery through production acceptance and reconciliation;
ship-it is its protected-merge engine and compatibility entrypoint. Keep all existing merge gates.
Use repository deep-review instead of the retired personal refine-pr workflow. A readiness verdict
of TERMINAL after merge ends only the merge operation. Retain the owner and dedicated wakeup until
the reviewed production plan is verified or explicitly blocked. Offline acceptance and checkpoint
validation do not authenticate provider evidence; inspect the recorded receipts.
