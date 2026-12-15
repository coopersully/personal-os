# Readiness State

Create `.context/ship-it/state.json` from freshly re-read, sanitized evidence. All `headSha` fields
must equal `pr.headSha`; never copy a prior decision forward after a push or base change.
Use the collector bundle plus live feedback and PR body and recorded local verification. The evaluator
requires source references but does not authenticate their contents; inspect each referenced record.

```json
{
  "pr": {
    "state": "OPEN",
    "number": 42,
    "repository": "owner/repository",
    "repositoryId": 123,
    "baseRef": "main",
    "mergeSha": "<live synthetic merge SHA>",
    "isDraft": false,
    "headSha": "<40-character SHA>",
    "pushedHeadSha": "<same SHA>",
    "baseSha": "<fresh remote base SHA>",
    "mergeable": "MERGEABLE",
    "mergeStateStatus": "CLEAN"
  },
  "worktree": { "clean": true },
  "base": {
    "headSha": "<same base SHA>",
    "evidenceHeadSha": "<PR head SHA>",
    "headContainsBase": true
  },
  "verification": {
    "headSha": "<PR head SHA>",
    "focused": "SUCCESS",
    "pnpmVerify": "SUCCESS"
  },
  "ci": {
    "headSha": "<PR head SHA>",
    "rulesVerified": true,
    "inventoryComplete": true,
    "selectedChecksVerified": true,
    "expectedRequiredChecks": ["CI required"],
    "expectedSelectedChecks": [],
    "expectedCheckApps": { "CI required": 15368 },
    "checks": [
      { "name": "CI required", "headSha": "<PR head SHA>", "appId": 15368, "status": "COMPLETED", "conclusion": "SUCCESS" },
      { "name": "Optional aggregate", "headSha": "<PR head SHA>", "appId": 57789, "status": "COMPLETED", "conclusion": "NEUTRAL", "required": false }
    ]
  },
  "feedback": {
    "headSha": "<PR head SHA>",
    "collectionComplete": true,
    "unresolvedActionable": 0,
    "unresolvedThreads": 0,
    "requiredApprovalsSatisfied": true,
    "approvalsCurrent": true
  },
  "selfReview": {
    "headSha": "<PR head SHA>",
    "complete": true,
    "newVerifiedFindings": 0
  },
  "metadata": {
    "headSha": "<PR head SHA>",
    "consistent": true,
    "body": "<exact current PR description including Work map>"
  },
  "merge": {
    "capabilitiesVerified": true,
    "normalMergeAllowed": true,
    "serverGatesVerified": true,
    "squashAllowed": true
  },
  "evidence": {
    "base": ["github.json#baseSha", "ancestry.json"],
    "verification": ["verification.json"],
    "ci": ["github.json#sources/checks", "github.json#sources/rules", "selected-scope.json"],
    "feedback": ["feedback.json", "feedback-ledger.json"],
    "selfReview": ["independent-review.json"],
    "metadata": ["metadata-audit.json"],
    "merge": ["github.json#sources/repository", "server-gates.json"]
  }
}
```

Determine expected required checks from live branch protection/rulesets, not from the checks that
happen to appear. Retain the complete raw check/status inventory. Include every reported current-head
CI/security execution check and every live-required or workflow-selected check in `ci.checks`.
An authenticated optional advisory review lifecycle status (such as CodeRabbit coverage) belongs in
feedback evidence, outside execution checks. Record provider/purpose and classification evidence;
never classify by display name alone or omit a required/selected check. Unknown classification
remains unresolved and blocks readiness. Advisory findings and threads
remain in the complete feedback ledger. Optional `NEUTRAL` or `SKIPPED`
checks may be marked `required: false`; a required check satisfies the gate only with `SUCCESS`.

For unselected background checks only, provide `required: false` and a nonempty
`backgroundEvidence` reference to the inspected workflow, provider and classification.
Examples include coverage equivalence and nonrequired security scans. Preserve their actual
outcomes. Investigate failures and route findings to the responsible owner. A confirmed
blocking finding remains actionable feedback. Only these evidenced background checks can
explain UNSTABLE when all selected checks passed and normal merge is otherwise available.
Never use this classification for an input to a selected job or a live-required context.

CodeRabbit is optional advisory review. Its absence, rate limit or skipped coverage does not block
readiness. Collect and adjudicate actual bot feedback alongside all other review surfaces; unresolved
threads and verified actionable findings still block. Preserve any check required by live GitHub rules.
Independent deep-review acceptance below is mandatory regardless of bot status.

Set `serverGatesVerified` only from live enforcement of GitHub Actions CI required and resolved
conversations for the normal protected PR path, including administrators. Honor any required
approvals. Zero approvals and strict=false are expected. Verify the latest head and base under
the merge claim. A changed base invalidates integration evidence. Set
`normalMergeAllowed` only from live actor authority and the normal protected merge path.
Administrator and deferred auto-merge fields are not supported; they never grant readiness.

Set `selectedChecksVerified` only after comparing workflow scope against the complete check
inventory. The required-check names from rules are a minimum; enumerate every selected scoped job in
`expectedSelectedChecks` (an explicit empty list only when none are selected). `expectedCheckApps`
maps the union of required and selected names to expected provider IDs. Every job in that union
must exist and succeed; optional skipped/neutral checks outside that union do not replace it. Normalize REST check status/conclusion to uppercase; map provider
identity and candidate SHA explicitly. Legacy commit statuses require equivalent authenticated
provider evidence; do not invent an app ID from a username.

A required context may appear once per distinct workflow when several workflows report it (here `ci.yml` and `pr-metadata.yml` both report `CI required`). Include the current result from each, with proven `workflowId`, `runId`, `runAttempt` and `event`; every one must succeed. Same-workflow or unproven duplicates stay ambiguous.

Each check may carry positive integer `workflowId`, `runId`, `runAttempt`, and nonempty `event`.
Only an older attempt of the same name/provider/head/workflow/run/event can be superseded by a newer
attempt. Missing identity, same-attempt duplicates, or different runs stay ambiguous. For separate
replacement runs, inspect scope and preserve explicit supersession evidence before assembling a
single applicable inventory. A pending latest attempt must remain waiting. Do not infer attempt
identity from timestamps or blindly join all checks to the newest workflow run.

Evidence references identify saved sanitized records or exact source URLs. Every listed record
must exist and support the assertion. Verification records include candidate, base, verifier inputs,
command, exit status, and time; reviews include exact candidate, reviewer, findings and dispositions;
Metadata evidence includes the actual PR body and verified task scope. Refresh after any edit.
Linear is optional. The evaluator validates the Work map offline, just like CI.
All counts are actual collected counts, including outdated unresolved threads. Zero actionable
findings does not imply zero unresolved threads. Missing approvals return WAIT. Required approval
policy comes from live rules; when no approval is required, explicitly record that evidence.

## Independent acceptance

The example above is the existing merge evidence envelope. It is not sufficient alone: add the
current independent `acceptance` record from [acceptance state](acceptance-state.md). The evaluator
requires every current CS ID, policy revision/digest, source head/base, independent identities and
a reviewed production plan before MERGE. After merge, TERMINAL only prevents duplicate merging;
use the production evaluator before completion.

## Hosted verification mode

`verification.mode: "hosted"` may replace `pnpmVerify: SUCCESS` only under the canonical
[delivery verification contract](../../../../docs/engineering/delivery-verification.md).
Set `equivalenceVerified: true` after comparing commands/configuration, with `equivalentChecks`
mapping `repository`, `lint`, `types-tests-coverage-builds`, and `browser` to the successful
distinct current-head CI stage jobs. Each value is a job-name string or a nonempty list for a
matrix stage. The Node row remains `Node quality`, which needs every `Node tests` shard and
`Node types` and `Node build` and so cannot succeed without them; the browser row includes all six
`Browser acceptance (<project>, <shard>/6)`
jobs for each of `desktop-chromium` and `mobile-chromium`. Require every matrix member and never reuse a job across
stages or fill multiple rows with a shared aggregate. These names must also appear in expected required/selected checks
with their provider IDs. The evaluator independently requires the current canonical Node/repository/lint names, all eight
browser members and both native jobs plus classification and source aggregate. Removing a
member from both the submitted coverage map and selected inventory cannot establish equivalence.
Set `localOnlyComplete` only after any additional native/platform or
issue-specific requirements pass. Record each attempted local failure in `localFailures` with
`classification` (`fixed` or `environment`), an `evidence` reference, and successful
`focusedReproduction`. Unknown failures block equivalence. An explicit pnpmVerify FAILURE requires at least one diagnosis record. The evidence map must include the
workflow revision, configuration comparison, workflow-run PR/head/base association, and failure diagnosis records; do not invent them.


## Git-verified prose and feature modes

For `repo: true` plus `node: true` use `verification.mode: "feature"` with the exact
Git-derived scope and source run below. Additionally select `Lint and format` and
`Feature tests and types` in that same attempt. Both scoped modes require a matching
receipt with forceFull false. Unselected matrices and scheduled runs do not block a PR.

For the canonical prose-only exception set `verification.mode: "prose"`, `focused: "SUCCESS"`,
current `headSha` and `baseSha`, and `scope` to the complete JSON from
`node .github/scripts/ci-scope.mjs --base <base> --head <head> --json`.
Record `sourceRun` with `headSha`, `baseSha`, positive integer `workflowId`, `runId`, `runAttempt`,
and `event: "pull_request"`. Authenticate the provider run's workflow and PR/head/base association
in collected evidence. `Classify changes`, `Repository contracts`, and `Source verification` must
be selected, successful GitHub Actions checks (app 15368) from that same run/attempt/event.
The evaluator recomputes the classifier from the actual checkout at the claimed head; stale Git,
unknown input, forged scope, missing/skipped source jobs or mismatched run identities cannot pass.
Explicitly classify unselected skipped provider jobs as `required: false` only after checking the
workflow's scope and complete job inventory. Do not omit selected security/metadata checks.
All normal review, protection, metadata, ownership and production-plan gates still apply.


### Stage A source observation

`ci.sourceObservation` is the shared collector's bounded live observation, not a green-check alias.
It binds `schemaVersion: 1`, `state: success`, `stable: true`, repository/PR number, head/base/ref,
body SHA-256 (matching `pr.bodySha256`), merge SHA, canonical workflow ID, run ID/attempt and
`event: pull_request`. It includes the validated source `receipt`, artifact ID/provider digest and
successful exact-attempt selected-job IDs/names. For full scope those are the merge-lane jobs
when `receipt.forceFull` is false and the complete inventory when it is true. When `verification.sourceRun` is present, all its
identities must agree. Missing/pending/malformed/stale data blocks readiness even with green checks.
Use `collect_evidence.py`'s `sources.sourceObservation`; do not synthesize it from status names.
The observer verifies provenance and bounded archive/job reads; the offline evaluator checks the
shape/bindings, not the authenticity of a fabricated caller record. Keep current collector evidence.

When GitHub regenerates an otherwise identical synthetic merge commit, `receipt.mergeSha` and
`receipt.workflowSha` remain the original source event identity while observation/`pr.mergeSha`
retain the current live identity. A mismatch requires `mergeCommitEvidence` with
`provider: github-rest`, exact `repository`, and `sourceCommit`/`liveCommit` records containing
`sha`, `treeSha`, `parentShas` and the exact current-repository GitHub REST commit `url`.
Both records must bind their requested original/live SHA, exactly ordered current base/head parents,
and the same valid tree SHA. Current `pr.repository`, `repositoryId` and `baseRef` must also agree
with the observation. No boolean, tree alone, branch name, timestamp, missing provider record or
foreign/stale tuple establishes equivalence. Same-SHA observations omit this extra evidence and
need no additional commit API reads. Keep provider responses/source references for owner inspection;
the offline evaluator does not authenticate fabricated caller JSON.
