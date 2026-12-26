# Expo cutover and automatic app builds

On December 24 Cooper approved switching the website and signed Mac releases to the Expo interface,
deleting the old one afterwards, and building and installing the Mac and iPhone apps after every
merge. See the [migration record](../engineering/expo-web-migration.md) and
[production controller](../../deploy/mac-mini/continuous.md).

## Switch to Expo

[PR #754](https://github.com/coopersully/personal-os/pull/754) merged on December 25. Merging it did not
change production: the Mac Mini runs an installed copy of the controller, so the last three items
happen after the merge.

- [x] Make the Expo-native shell the default and refuse the compat shell in production.
- [x] Cover registration, setup, the Google return and every workspace in the shell, on desktop and
  phone sizes, and run it in CI against the release candidate.
- [x] Report the checked state of setup checkboxes to assistive technology.
- [x] Build signed Mac releases from the Expo renderer, and count `apps/mobile/` as a desktop change.
- [x] Build the production export on the Mac Mini host.
- [x] Install the new controller revision on the Mac Mini.
- [x] Confirm the live site. On December 25 it served `5fa0f0fe` with renderer `expo-export` and shell
  `expo-native`, and the sign-in page loaded. The signed-in pages were not checked there.
- [ ] Stop Cloudflare turning the worker script's `no-cache` into four hours. Browsers check for a new
  worker past their cache anyway, so this is low priority.
- [x] Recover when one of the app's scripts fails to download. The first load of the live site was
  blank once (`ERR_QUIC_PROTOCOL_ERROR`) until a reload. `load-recovery.js` now reloads once, then
  shows a message with a **Reload** button.
- [ ] Confirm a signed Mac release from the Expo renderer.

## Automatic app builds

The job is `deploy/apps/`; it runs on the MacBook, which has Xcode, the signing identity, the paired
iPhone and the installed Mac app.

- [x] Build and install the Mac app after each deployed merge. The first build, `6d74431c`, took about
  nine minutes on December 25.
- [x] Build and install the iPhone app after each deployed merge. Build `24.20261225.424` installed on
  December 25; two earlier tries lost the phone or Apple's signing service, and both are now retried.
- [x] Prove both with a real merge: `ab3d3d61` reached both apps with nobody touching them. Neither
  installed app was opened and looked at.

## Remove the old interface

Pages the Expo shell still loads from `apps/web` stay.

- [x] Delete the compat mode, the old website's Docker output and the Mac and Windows overlay that
  could still build it. Windows now compiles the Expo renderer.
- [x] Let the Metro resolver read Windows paths. Without it the Windows build failed on main.
- [x] Run the browser matrix on the Expo export (details below).
- [x] Delete the Vite app entry, its build and its comparison tools. `pnpm dev` starts Metro. The old
  worker's client stays as a frozen fixture, so the upgrade rehearsal still covers old browsers.
- [x] Delete the old pages the shell no longer opens, with their styles and packages. See the
  [cleanup checklist](codebase-cleanup.md).
- [ ] Port what the shell still loads from `apps/web`: downloads, the Mac app's Settings and the detailed
  Finance tools.

### What the browser tests cover now

The old specs asserted the deleted screens; run on the export, nearly all failed on missing old
labels. They were replaced by journeys through the new screens on desktop and phone sizes.

| Kept or new | Covers |
| --- | --- |
| `workspaces.spec.ts` | Navigation, Back and reload, no sideways scroll, tasks, mail, transactions, events, hand-kept accounts, settings recovery, memory, profile, another account's records |
| `rituals.spec.ts` | A due ritual on Today, and the desktop ritual card |
| `desktop-settings.spec.ts` | Server connection and notification settings in the desktop app |
| `finance-setup-modes`, `workspace-feedback-recovery`, `expo-*`, `installed-task-journey`, `release-host-journey`, `public-documentation`, `desktop-downloads` | As before, on the new screens |

No browser test covers these on the new screens any more; the Expo app's unit tests still do.

- Texting conversations, managed mail lists, attachments, and duplicate account review.
- Memory search history, Trash and restore; reminder defaults; ritual editing and history.
- Conflicts between two open settings pages, and a partly confirmed change to several tasks.
- Weather failure on Today.
- The desktop title bar and sidebar shortcuts.

Moving to the new screens found four bugs, all fixed in
[PR #784](https://github.com/coopersully/personal-os/pull/784):

- **Detailed view** in Finances opened Today.
- A phone browser's Back left nohmi after switching workspaces.
- The calendar's keyboard shortcuts stopped after paging once.
- Messages were drawn above the window on the account recovery screen, whose only feedback they are. Their
  layer also spanned the window and took clicks beside the message.

Still open: text typed into sign-in before its script has loaded can be lost, and an editor opened
from a direct link stays open after saving.

## Accepted follow-ups

- [ ] Connect a bank during browser setup.
- [ ] Mail header while an email is open.
- [ ] "After login" label on sign-in.
- [ ] Map `accessibilityState` to ARIA on web elsewhere: React Native Web ignores it.

## Main stopped on a Spending test

- [x] Shard 7 failed on main at d69cdbf7: "reads Spending once after a save" counted two reads. When an
  open list was refused within a few milliseconds of the new total landing, the app read Spending again
  for nothing. It now sees that the total already moved on. A test makes both land together; it failed
  every time before the fix.

## iPhone updates failed while the MacBook was asleep

- [x] Two iPhone builds were thrown away on Dec 25 because the MacBook was offline, then closed, while
  Apple's servers were needed to sign them. The compiled app is now kept and signed on a later pass.
- [x] Copy the new `ship.mjs` and `plan.mjs` to the MacBook after merging.

## Calendar browser test failed late at night

- [x] Main failed at a4be3c56 around 11:45 PM New York time. The sample evening event then ends at midnight,
  and the test moved it 15 minutes later, which draws it once per day. It now moves the event earlier.
