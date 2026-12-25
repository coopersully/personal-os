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
- [ ] Install the new controller revision on the Mac Mini.
- [ ] Confirm the live site: `/release.json`, sign-in, and worker scripts not cached at the edge.
- [ ] Confirm a signed Mac release from the Expo renderer.

## Automatic app builds

The job is `deploy/apps/`; it runs on the MacBook, which has Xcode, the signing identity, the paired
iPhone and the installed Mac app.

- [ ] Build and install the Mac app after each deployed merge.
- [ ] Build and install the iPhone app after each deployed merge.
- [ ] Prove both with a real merge.

## Remove the old interface

- [ ] Delete the Vite app host, its build, CI matrix and compat mode, once the switch is live.
  Pages the Expo shell still loads from `apps/web` stay.

## Accepted follow-ups

- [ ] Connect a bank during browser setup.
- [ ] Mail header while an email is open.
- [ ] "After login" label on sign-in.
- [ ] Map `accessibilityState` to ARIA on web elsewhere: React Native Web ignores it.
