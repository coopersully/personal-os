# Worktree setup

Keep worktree setup independent of Git fixture timeouts while retaining repository verification.

- [x] Verify a clean detached checkout fetches the repair from a local origin, installs locked dependencies and creates its environment without running Node tests.
- [x] Confirm missing runtime files and invalid shell or JavaScript syntax still fail setup.
- [x] Run `pnpm check:repo` separately, including all 55 coverage collector tests.
- [ ] Delivery owner confirms the repair reaches main so new worktrees fetch it.
