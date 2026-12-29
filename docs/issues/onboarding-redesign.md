# New app onboarding

Owner: thread "Redesign the app onboarding". Prototype and flow:
<https://claude.ai/artifact/SRrfHxzdyq85r427oD2Tan>. The look is waiting for Cooper's answer.

One continuous scene asks for everything nohmi needs by default: name, email, phone, workspaces,
imports, notifications, location, briefing time and the agent to use. Phone and name can be skipped.
Each step can be opened further for people who want more control.

## Groundwork

- [x] The confirmation email carries a six-digit code beside its link.
  `POST /v1/auth/email-verification/code` accepts it from the signed-in person. A code works once,
  for 30 minutes, and a person gets five tries in 30 minutes. No migration: the code is worked out
  from the stored token hash and the server's encryption key.
- [ ] A screen that takes the code. **Do not merge the email change before this**, because the email
  tells people to type it in nohmi.

## Screens (after Cooper's answer)

- [ ] Native sign-up, with an invitation code or link
- [ ] Phone, with the existing texting consent
- [ ] Workspaces and imports, loading while the person goes on
- [ ] Apple Reminders on this iPhone (new iOS permission; the server import exists)
- [ ] Notifications, then a level for each workspace. One button before Apple's question
- [ ] Location, or a typed city
- [ ] Briefing time and check-ins
- [ ] Preferred agent, and what it may see and change
- [ ] Remove the separate tour and Today's setup questions
- [ ] Phone, web and Mac sizes, Reduce Motion, largest text, VoiceOver

## Evidence

- `account-email.integration.test.ts`: right code, wrong code, another person's code, reuse, expiry,
  the try limit, and the link still working after the code expires.
