# noMail, noTasks, noCalendar, noFinances and noNotes

Outcome: each workspace can be on the iPhone as an app with its own icon, name and card in the app
switcher, and opens straight on that workspace. Cooper chose all five on December 30, 2026, and
named them with nohmi's “no” the day after. nohmi itself keeps every workspace.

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
- [x] Leaves widgets, Siri, `personal-os://` and web links to nohmi. First setup and the tour stay there
  too.
- [x] Connects banks in nohmi, because a bank's own app returns to the app that owns nohmi's web links.

## Notifications

Each app shows its own, with its own icon and name, and a tap opens it. Exactly one app on an iPhone
shows an alert.

- [x] noMail: new mail and what the agent did. noFinances: changes in money. noTasks: due tasks and
  reminders, sent by the server, so noTasks doesn't have to be opened for them to be right. noCalendar:
  an account that stopped updating, its only alert today. noNotes has none.
- [x] nohmi keeps the morning briefing, and a broken connection that several workspaces use.
- [x] noMail, noTasks, noCalendar and noFinances ask iOS for permission the first time they open. noMail,
  noTasks and noFinances have one switch in their Settings; noCalendar links to iOS Settings.
  The choice is the same one nohmi had, through the shared Keychain. nohmi's settings open the app's.
- [x] nohmi sends an alert itself when the app is not installed, may not alert, or Apple refuses its
  device. If Apple refuses noTasks and nohmi takes no alerts from the server, nohmi schedules due tasks
  on the iPhone itself, from the next time it opens. An app whose switch is off stays off; nohmi does not send instead.
- [x] The limits of 4 an hour and 12 a day still cover Mail and Finances together. Due tasks have their
  own limit of 30 a day, and several due at once are one alert.
- [x] All four apps with alerts registered on the iPhone (January 1). Apple refused noFinances' first alert
  and nohmi showed it instead
- [ ] Apple's reason for that refusal, now logged as `native_push_refused`, and the fix
- [x] An install that needs the iPhone unlocked keeps the build and waits
- [ ] A real alert from noMail, noTasks and noFinances, confirmed on the iPhone

## Building and installing

- [x] Copies the archive, sets the name, icon and bundle ID, and signs it for export
- [x] Give the five apps [their own icons](../design/brand-kit.md#identity). Keep Solid and Sun
  available for shortcuts. Checked the opaque 1024px artwork, picker and icon selection tests.
  Compiled all five alternates with Xcode.
  Compared Silk, Reminders, Flip, Cards and Autograph with the native apps in a Home Screen mockup.
- [x] The MacBook job builds and installs them after the iPhone app. One deleted from the phone stays
  deleted
- [x] Signed for registered iPhones with production push, like nohmi. noMail and noTasks were exported
  this way on December 31, 2026
- [ ] All five exported, installed and named on the iPhone
- [x] On Cooper's iPhone: all five installed on December 30, 2026
- [ ] Each opens signed in on its workspace, confirmed on the iPhone
- [ ] The MacBook job keeps them updated

## Limits

- After noTasks is deleted or loses permission, nohmi has to be opened once to schedule due alerts again.
- Alerts move to an app once it has been opened and allowed to send them.
- Due alerts nohmi had already scheduled still show until nohmi is next opened, so one can come twice.
- The Focus filter for Mail in iOS covers nohmi, not noMail.
- nohmi has no alerts for upcoming events, so noCalendar has none.
- The signing profiles last a year, until November 2027.
- Apple's guideline 4.3(a) does not allow several copies of one app in the App Store. This is for
  registered iPhones only.
