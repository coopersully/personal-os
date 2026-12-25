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
- [ ] Build and install the iPhone app after each deployed merge.
- [ ] Prove both with a real merge.

## Remove the old interface

Pages the Expo shell still loads from `apps/web` stay.

- [x] Delete the compat mode, the old website's Docker output and the Mac and Windows overlay that
  could still build it. Windows now compiles the Expo renderer.
- [x] Let the Metro resolver read Windows paths. Without it the Windows build failed on main.
- [ ] Delete the Vite app entry and its build, and run the browser matrix on the Expo export. The
  matrix still runs on Vite, so its coverage has to move first.

## Accepted follow-ups

- [ ] Connect a bank during browser setup.
- [ ] Mail header while an email is open.
- [ ] "After login" label on sign-in.
- [ ] Map `accessibilityState` to ARIA on web elsewhere: React Native Web ignores it.
