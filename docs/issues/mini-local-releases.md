# Local server deployments

- [x] Select Git main without an Actions API call. Complete a safe ancestor and batch queued merges.
- [x] Preserve health budgets, encrypted backup, disk checks, maintenance and failure handling.
- [x] Share the host slot and separate the timer and dedicated Docker socket from release logic.
- [x] Select native ARM64 or AMD64 from the isolated Docker server. Reject unknown platforms before installing dependencies.
- [x] Report the live revision independently of background CI. Patch the two dependencies flagged by the production audit.
- [x] Exercise the burst, divergence, lock and recovery paths, including public gateway routing.

After merge, verify the installed controller, local image provenance, backup and app, API and MCP responses on the production host.
