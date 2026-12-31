# New app onboarding

Owner: thread "Redesign the app onboarding". Design:
<https://claude.ai/artifact/SRrfHxzdyq85r427oD2Tan>. Cooper turned down a first version with a sun and
sky, then chose "Build it" for the nohmi one on December 30, 2026. The contract is
[Setup](../design/pages/setup.md).

One continuous scene asks for everything nohmi needs by default: name, email, phone, workspaces,
imports, notifications, location, briefing time and the agent to use. Phone and name can be skipped.
Each step can be opened further for people who want more control.

## Built

- [x] The confirmation email carries a six-digit code beside its link.
  `POST /v1/auth/email-verification/code` accepts it from the signed-in person. A code works once,
  for 30 minutes, and a person gets five tries in 30 minutes. No migration: the code is worked out
  from the stored token hash and the server's encryption key.
- [x] Sign-up on iPhone, and the same pages in the browser and on the Mac
- [x] Phone, with the existing texting consent
- [x] Workspaces and imports, loading while the person goes on
- [x] Apple Reminders on this iPhone: a small Swift module and a new iOS permission
- [x] Notifications. One button before Apple's question
- [x] Location, or a typed city
- [x] Briefing time and check-ins
- [x] Preferred agent
- [x] The first-launch tour and Today's setup questions removed
- [x] The other way to enroll in texts added to the public SMS terms

## Remaining

- [ ] See the iPhone-only pages, code autofill, Reminders, VoiceOver and the largest text in a simulator or
  on a phone, from a build with the Swift module
- [x] Movement slows into place without overshooting, after Cooper turned down pops on December 30
- [ ] A notification level for each workspace, once Settings has them

## Evidence

- The iOS Release simulator build, with the Reminders module, succeeded on December 31 at 3a4678a6. Only
  tests and this page changed after it.
- `account-email.integration.test.ts`: right code, wrong code, another person's code, reuse, expiry,
  the try limit, and the link still working after the code expires.
- `apps/mobile/src/features/onboarding`: which questions are asked, sign-up, every page, saving in
  order, leaving offline, copying Reminders twice.
- `shell/account-setup.test.tsx`: the browser and Mac host, replay, and a connection's return.
- `e2e/expo-account-journeys.spec.ts`: a real account made and set up, desktop and phone width.
- On December 31, merged with main: every unit and integration test, coverage, the production builds and
  every browser journey at desktop and phone size passed in a cloud container.
- Looked at in a browser on December 30 at 390 x 844, 375 x 667 and 1280 x 900, light and dark.
  The iPhone-only pages were drawn there too, but have not been seen on iOS.
