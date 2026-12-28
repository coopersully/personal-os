# The iPhone app closes, and pages come up blank

Reported December 25, 2026 on build 24.20261225.905 (`db4e314b`): the app closed by itself on several
workspaces and others were blank.

## Cause

Hermes, the iPhone app's JavaScript engine, has only `Collator`, `DateTimeFormat`, `NumberFormat` and
`getCanonicalLocales` of `Intl`. Node and browsers have the rest, so tests and type checks passed.

- `Intl.PluralRules` ran while the Agents code loaded. An error at that moment closes the app; no error
  screen can catch it.
- `Intl.ListFormat` failed in Agents pages, automations and the reason under a Mail question.
- `Intl.supportedValuesOf` failed when a bill with a confirmed amount was read, so the read behind
  Finances failed, and it broke the money step of a ritual.

The phone's four crash reports show an abort from a native call, which fits a fatal JavaScript error, but
carry no message. The installed engine was checked and has none of the missing names.

The blank pages were a separate fault. Since expo-router 58, its tabs draw only the pages declared as their
children. `WorkspaceStage` declared none, so Today, Tasks, Mail, Finances and Calendar all drew nothing under
the header, with no error. A simulator showed the same, also with the fade taken out. The tests used a stand-in
for the tabs that drew every page.

## Tasks

- [x] Use `wordList` and `isKnownCurrency` from `@personal-os/domain` instead.
- [x] Remove what Hermes lacks from `Intl` in every `apps/mobile` test, so a use of it fails there.
- [x] `scripts/check-app-runtime-contract.mjs`, in `pnpm lint`, rejects these names in app and shared code.
- [ ] Open every workspace and Settings, Agents in a release build.
- [x] Find whether blank pages have a second cause.
- [x] Declare every workspace in `WorkspaceStage`; its test stand-in now leaves out undeclared pages too.
- [ ] Install on the phone and confirm with Cooper.
