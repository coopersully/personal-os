# Desktop restart confirmation

Salvage from [PR #243](https://github.com/coopersully/personal-os/pull/243). The desktop rail pet
and update shortcuts are not ported: they are new web-only shell work, and Expo is the one UI.

- [x] Withdraw an open "Restart to update" confirmation when the ready version changes or the
  update status can no longer be read, so a stale confirmation cannot install an unverified update.
- [x] Hide the restart action while the status read is failing.
- [x] Regression tests fail on main and pass with the fix (`updates.test.tsx`, 21 tests).
- [ ] Candidate verification and independent review before merge.
