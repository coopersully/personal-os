# Cut the pull request CI wait

Cooper asked on Dec 15 2026 for faster CI, keeping verification strong before merge. Earlier
work got each CI job under 5 minutes; this effort removes what still made the wait long.

## Before (measured Dec 15 from the Actions API)

- With an idle queue, CI on a ready PR finished in 8 to 13 minutes, but CodeQL default setup
  finished 17 to 25 minutes after the push: Swift took 8 to 20 minutes on macOS and Rust 8 to 13.
- When several PRs ran at once (Dec 14 evening), jobs waited 15 to 75 minutes for a runner and a
  PR took 2 to 4 hours. The repository is public, so minutes are free and the limit is GitHub's
  concurrent-job cap (20 Linux jobs, 5 macOS). Every PR spent 13 CI jobs + 5 CodeQL jobs, plus
  10 coverage-equivalence jobs whenever package.json or the lockfile changed (every Dependabot
  PR), and a full scheduled run (about 30 jobs) started every six hours.

## Changes

- [x] CodeQL moves from default setup to `.github/workflows/codeql.yml`: PRs scan
  JavaScript/TypeScript, Actions and Python; Swift and Rust scan on pushes to `main` that touch
  them and weekly.
- [x] Coverage equivalence skips PRs whose package.json or lockfile change does not touch Vitest
  or V8 coverage versions.
- [x] Dependabot groups weekly minor and patch bumps into one PR per ecosystem.
- [x] The scheduled full CI run is daily instead of every six hours.
- [ ] Disable CodeQL default setup (repository setting) so the workflow's results upload.
- [x] Rust scan verified on the hosted runner (10 to 12 min). Swift could not get a macOS arm64 runner (GitHub capacity notice, Dec 15); verify with a manual run after merge.
- [ ] Measure the after time on a real PR.

## Not done, and why

- A self-hosted runner on the Mac Mini: this repository is public, so any fork PR could run code
  on the machine that hosts production. GitHub advises against self-hosted runners on public
  repositories.
- A paid plan: GitHub Pro raises the cap to 40 concurrent jobs for $4 a month. Cooper's call.

## PR metadata runner time

Clients and release owns this prerequisite. The previous description gate could poll for
55 minutes in a 60-minute job, competing with the source checks it needed.

- [x] Release the runner after one bounded observation on edits and transitions to ready.
  Keep both protected checks, exact source verification and live Work map validation.
- [x] Test draft, ready, edit, synchronization, stale candidate, failure and recovery behavior.
  All 125 checks in the source observation, gate and scope suites passed locally. The pending
  fixture reads the source inventory at the start and end of one observation, then fails.
  The same ready event passes after its source receipt and all required jobs are available.
  An earlier full draft result from the same second cannot clear either the ready check
  or an edit that immediately replaces it. A second ready transition rejects earlier
  ready receipts and retries. A later synchronize or reopen can recover.
- [x] Confirm the bounded GitHub timeline read with local credentials on an open PR and
  a merged PR. Both returned the corresponding ready transition.
- [x] Fix the [Node shard 4 failure](https://github.com/coopersully/personal-os/actions/runs/50554157784/job/155989884247).
  The Expo shell test checked the notice before its passive effect ran. It now waits for
  Sonner to receive the exact title and description once and checks that neither appears
  inline. It repeats both checks after navigation. All 26 shell tests passed locally.
- [ ] Verify Actions token access, hosted timing and both protected results on the exact reviewed candidate.

## Time to a merge decision

The delivery owner measures from PR creation or the latest genuine push, including
queue and setup. Report every wait above 180 seconds. A retry or a transition to
ready does not restart the clock.

- [x] Measure the Git inputs used by classification and PR metadata. Across the same
  50 commits ending at `f0e7c7044`, locally generated packs for all objects totaled
  41,600,442 bytes. All commits and trees plus the sparse files took 797,859 bytes.
  A fresh checkout wrote 75 of 6,349 files. This excludes hosted network and queue time.
- [x] Keep full history and verify the saved scope when a feature path is outside
  the working tree. A second change in the domain package still requires full checks.
  The scope, source observation and gate suites passed 126 checks.
- [ ] Compare checkout and end-to-end time for the next reviewed candidate. Include
  the live Work map and exact source receipt, separate metadata retries, and waits
  behind newer changes to main. A smaller checkout alone cannot establish the target.
