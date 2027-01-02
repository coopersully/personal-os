# Automatic Mac and iPhone builds

After a merge reaches production, Cooper's MacBook builds that same commit, replaces the Mac app and
installs the iPhone app. It runs on the MacBook because Xcode, the signing identity, the paired
iPhone and the installed Mac app are there; the Mac Mini has none of them.

`ship.mjs` runs one pass every three minutes from a LaunchAgent:

1. It reads the revision the hosted API serves (`/health/ready`), so an app is never newer than its
   server. Commits merged while a build runs are covered by the next, newest build.
2. It skips an app when nothing it uses changed (`affectsApps` in `plan.mjs`).
3. It builds in its own Git worktree at low priority, on power or with at least half a battery.
4. It replaces the Mac app when nohmi is not in front, or the Mac has been idle for ten minutes, then
   reopens it in the background. The previous app is kept in `previous/`.
5. It installs on the iPhone while it is locked, or after 30 minutes regardless. An iPhone that is
   away is retried on every pass, not counted as a failure.
   If the connection drops during the install, the finished build is kept and tried again after 5
   minutes, then less often, up to once an hour.
   After an Xcode or iOS update the iPhone must be unlocked once near the Mac before it accepts an
   install. A notification says so, the build is kept, and every pass watches for it.
   After installing, it asks the iPhone for the new build number for up to 30 seconds.
   Signing needs Apple's servers. When they are out of reach, for example because the Mac is offline
   or its lid was closed, the compiled app is kept and signed later on the same schedule. After five
   misses a notification asks to unlock the Mac and check that Xcode is still signed in.
6. A revision that fails twice shows a Mac notification and waits for the next merge.

## Workspace apps

noMail, noTasks, noCalendar, noFinances and noNotes are workspaces as iPhone apps of their own. After the
iPhone app is built, `apps/mobile/scripts/workspace-apps.mjs` copies its archive once per workspace and
gives the copy its name, icon and bundle ID (`app.personal-os.mail`). They are installed the same
way, with the same build number and the same signing, with production push. Xcode registers their App IDs
and profiles by itself; noMail also has `app.personal-os.mail.notifications`. One the owner deletes from the phone does not come back; remove
it from `placed.apps` in `state.json`, and `installed` beside it, to install it again.

Each iPhone build has its own number, such as `24.20261225.485`: the day and minute it was built, UTC.

## Operate

```sh
cd ~/Library/Application\ Support/nohmi-app-ship
node bin/ship.mjs status   # what is installed, waiting or failing
node bin/ship.mjs hold     # stop new passes, for example during a manual device test
node bin/ship.mjs resume
```

`ship.log` lists each pass that did something and `build.log` holds the latest build output. A hold
does not stop a build that is already running.

## Install

The installed copy does not update itself: copy `ship.mjs` and `plan.mjs` into `bin/` again after
changing them. `config.json` (mode 0600) is private and not in the repository:

- `apiOrigin`: the hosted API origin.
- `worktree`: a detached worktree used by nothing else. Its generated changes are discarded.
- `phone`: the paired iPhone's device identifier.
- `workspaceApps`: which of `mail`, `tasks`, `calendar`, `finances` and `notes` to install as their own
  apps. Leave it out for none.
- `macSigning`: the `PERSONAL_OS_*` signing variables `embed-widgets.sh` requires. Keep the two
  provisioning profiles beside this file, not in a temporary directory.

Copy the plist to `~/Library/LaunchAgents/` and load it:

```sh
launchctl bootstrap gui/$(id -u) ~/Library/LaunchAgents/me.coopersully.nohmi.app-ship.plist
```

It needs the owner logged in, Xcode signed in to the Apple account, and unexpired development
profiles for the Mac app.
