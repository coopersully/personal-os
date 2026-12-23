# Ask for permissions once, alert by default, refresh with the nohmi mark

Outcome: a new person gets every permission nohmi needs in one place, alerts work without hunting for
switches, and pulling down refreshes any page that shows data. Second step of the December 23 plan to
restore the iPhone app's polish. Cooper asked for all three on December 23.

## Done

- [x] One page after sign-in for notifications and location, also shown once to people already signed in.
- [x] Due task, Mail and Finance alerts on by default once iOS allows them. An explicit off stays off.
- [x] Notification switches that match what iOS allows.
- [x] Pull to refresh on main pages, record details, decisions and read-only settings, with the pulsing mark.
- [x] One failure message per pull, however many reads fail.
- [x] Design rules updated: `AGENTS.md`, `docs/design/feedback.md`, `mobile-forms.md`, `mobile-frontend.md`.

## Decisions

- The page has one button, Continue. Apple asks apps not to add their own way out before an iOS
  prompt, because the prompt already offers one.
- No pull on forms that hold a draft, sheets, ritual steps or chat. Chat is an open question to Cooper.
- "Allow Once" for location clears iOS's answer at each launch, so location alone never reopens the page.

## Remaining

- [ ] Look at the mark's position on a simulator or iPhone: Today, Mail, Tasks lists, Settings.
- [ ] New iPhone build, then check the page on Cooper's phone.

## What could still fail

- The mark sits in the 60 points iOS holds open while refreshing. That number is Apple's, not read from
  the system, so a future iOS could move the gap.
- Alerts depend on Apple's push service and the person's Focus settings. The app confirms registration,
  not delivery.
