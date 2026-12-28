# Keep room on the Mac that runs nohmi

Owner: Cooper. Backup rule chosen December 26, 2026.

Each release made a database backup of about 0.8 GB and nothing removed old ones, so a busy day used
over 12 GB. Releases stop under 6 GB free.

- [x] Find what grew, and give unused space in the container machine back to the Mac (17.8 GB, attended).
- [x] After a completed release, keep the five newest backups and the newest of each of the last seven days,
      and delete the rest (`backupPlan` and `pruneBackups` in `deploy/mac-mini/commands.mjs`).
- [x] Install the changed controller on the Mac. The installed copy doesn't update itself.
- [x] Check after the next release that only the expected backups are left and `status` shows no error.
      It deleted 17 and kept 6, December 26, 2026.
- [ ] See whether the container machine's disk file keeps growing with each release.

Not part of this: backups still exist only on that Mac, and restoring one is not tested by this change.
