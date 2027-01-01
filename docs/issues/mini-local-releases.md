# Local server deployments

- [x] Select Git main without an Actions API call. Complete a safe ancestor and batch queued merges.
- [x] Preserve health budgets, encrypted backup, disk checks, maintenance and failure handling.
- [x] Share the host slot and separate the timer and dedicated Docker socket from release logic.
- [x] Select native ARM64 or AMD64 from the isolated Docker server. Reject unknown platforms before installing dependencies.
- [x] Report the live revision independently of background CI. Patch the two dependencies flagged by the production audit.
- [x] Exercise the burst, divergence, lock and recovery paths, including public gateway routing.

After merge, verify the installed controller, local image provenance, backup and app, API and MCP responses on the production host.

## Continuous availability

- [x] Keep the original gateway and tunnel up while transitioning between healthy origins.
- [x] Separate the request-only API from scheduler and migration ownership.
- [x] Take the normal encrypted snapshot online and an additional recovery point after activation.
- [x] Stop automatic promotion on unreviewed migration changes or ambiguous routing.

## Long requests during gateway reloads

A request kept an old worker open for 16 minutes and 22 seconds. The worker exited
cleanly after the 15-minute controller deadline. The deployment owner verified both
origins and the pre-switch snapshot, completed the handoff, checked the second
encrypted snapshot and observed 360 successful public probes through the recovery.

- [x] Reproduce the missed drain, retain the normal deadline on uncertain state and cap
  an observed graceful drain at 30 minutes from the same start time.
- [x] Confirm a late response cannot prematurely retire an origin and a lost replacement
  revokes extra time. Exercise a real nginx reload and an intact transfer on an
  isolated instance with an accelerated controller clock.
- [ ] Deployment owner to install the verified controller and check release state, public
  probes and backup receipts after rollout. A main merge alone leaves the installed
  controller unchanged.
