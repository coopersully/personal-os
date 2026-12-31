# Mail, Tasks, Calendar, Finances and Notes as their own apps

Outcome: each workspace can be on the iPhone as an app with its own icon, name and card in the app
switcher, and opens straight on that workspace. Cooper chose all five on December 30, 2026. nohmi
itself stays as it is.

They are the same app installed again, not split code: the finished build is copied once per workspace
and told which one it is ([script](../../apps/mobile/scripts/workspace-apps.mjs)).

## What a workspace app does

- [x] Starts on its workspace. Its header has no name and no switcher, only search and “…”; another
  workspace or page opened from it has Back.
- [x] Reads as an app of its own: “Settings”, not “Mail settings”, and no “workspace” in its wording.
  Screens use `inOwnApp` for words that differ ([source](../../apps/mobile/src/navigation/app-words.ts)).
- [x] Search and the settings in “…” stay on that workspace. “Open nohmi” in “…” opens the full app.
- [x] Shares nohmi's sign-in through the main app's Keychain group. A sign-in from any of them is taken
  up by the others and never erased by one holding an older session.
- [x] Signing out, deleting the account and revoking this iPhone happen in nohmi, from “…” and from
  Settings. That ends the sign-in for every app and clears the widgets.
- [x] Leaves notifications, widgets, Siri, `personal-os://` and web links to nohmi, so nothing arrives
  twice. First setup, the tour and the permissions page stay there too.
- [x] Connects banks in nohmi, because a bank's own app returns to the app that owns nohmi's web links.

## Building and installing

- [x] Copies the archive, sets the name, icon and bundle ID, and signs it for export
- [x] The MacBook job builds and installs them after the iPhone app. One deleted from the phone stays
  deleted
- [x] A Mail copy of the December 30 build signs with the shared Keychain group, using the team's
  wildcard development profile
- [x] On Cooper's iPhone: all five installed on December 30, 2026
- [ ] Each opens signed in on its workspace, confirmed on the iPhone
- [ ] The MacBook job keeps them updated

## Limits

- The iPhone needs Developer Mode on. The wildcard profile expires on December 17, 2027.
- A notification opens nohmi, not the workspace's app.
- Apple's guideline 4.3(a) does not allow several copies of one app in the App Store. This is for
  registered iPhones only.
