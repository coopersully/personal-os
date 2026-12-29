# Keep deploys moving when GitHub has no Apple silicon Mac

Outcome: a change merged to main deploys as soon as GitHub has a Mac, without anyone re-running CI.

On December 28, 2026, six main CI runs in a row (05c4a546 to d0ad9acd) failed only because
`Desktop (macos-15)` got no machine in 15 minutes: "The job was not acquired by Runner of type hosted
even after multiple attempts". Production stayed on 739d75a5. Other projects report the same shortage.

- [x] When CI fails on main, `retry-missing-runner.yml` looks at the newest push. If the only
  thing wrong is a job that never got a machine, it runs that job again and waits, until a machine comes. A job
  that ran and failed keeps its result.
- [x] Start it from the CI failure. Its first version only had a 10-minute schedule, and GitHub didn't run that
  once in 100 minutes. (`outside-check.yml` has the same problem: every 15 minutes became every 4 to 11 hours.)
- [x] Watch it bring a real main run back: it started f667122a again by itself at 20:49 UTC, right after GitHub
  dropped the job.
- [x] Stop the Intel package from holding up a deploy. It isn't required, but 9b18199c passed everything that is
  and still didn't deploy, because the package job failed on a download and then got no machine.
- [x] Production deploys a commit after 853: 9b18199c, on Dec 28.

Tried and dropped: running the job on GitHub's Intel Macs
([run](https://github.com/coopersully/personal-os/actions/runs/52345606269/job/161900052359)). The builds
and Rust tests pass, but the Swift tests that draw the desktop pet crash there ("Target device
architecture is nil"), and skipping them would lose coverage.

Also held up deploys the same day: an advisory for `node-forge` below 1.5.0 (GHSA-4f24-j528-49r3, low) was
published, and `Node build` fails on any advisory. Only the Expo command line uses it, to build.

- [x] Raise the `node-forge` override to 1.5.0. `pnpm audit --prod` finds nothing.
