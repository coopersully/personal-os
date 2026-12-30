# A broken connection can't be missed

Requested by Cooper on Dec 30, 2026: a connection to Plaid, Apple, Google or anything like it that fails
should send an immediate, high-priority notification to the phone, and show in a very visual way where it
matters. “Your mail may be out of date” in small text is not enough when an email may be missing. It should
be beautiful, easy to spot, not obtrusive for no reason, and stay until it is resolved. The rules are in
[feedback](../design/feedback.md#when-a-connection-breaks).

## Notification

- [x] One definition of broken for the notification and every page, in the API.
- [x] Sent at once when a sign-in ends, and after half an hour and three failures when nohmi can't get through.
- [x] Once per break, with a ceiling of its own, held by quiet hours and dropped if fixed by then.
- [x] Time-sensitive, and names no address or bank.
- [x] A tap opens the repair of a single broken connection, or Today when there are several.

## Pages

- [x] One alert in Mail, Calendar, Finances (Overview and Accounts) and Today, without an X.
- [x] No smaller notice about the same connection beside it, and no summary over it.
- [x] One short row, the same height for any number of broken connections. Cooper, on the first version:
  “way too vertically large. It's like taking up the whole screen.”
- [x] The workspace switcher names what isn't arriving.
- [x] Reconnect starts the repair on the account's page.
- [x] The smaller Reconnect left in Mail, for a missing permission, is in Mail's color.
- [x] Settings > Connections keeps an address on one line beside “Needs attention”.

## Reconnecting

Cooper, Dec 30: “super confusing. the desktop app also doesnt evne let you reconnect it in a browser. … everything
is yellow but not clickable.”

- [x] Every “Are you sure?” works in the Mac app. Its web view has no confirmation box and answered no to all
  of them, so Reconnect, Disconnect and every other button that asks first did nothing.
- [x] Reconnect opens the browser at once, without a question before it.
- [x] The account page starts with what is wrong, since when, why, and one button. While the browser is open it
  says what to choose there, and it updates by itself.
- [x] Mail and Calendar show once each, in a quiet color. Sync now is hidden while signed out.
- [ ] Press Reconnect in the installed Mac app after its next build.

## Evidence

- `connection-problems.integration.test.ts`: what counts, one alert per break, quiet hours, ceilings, taps.
- `connection-problem.test.ts`: the words. `connection-alert.test.tsx`: the alert and its repair.
- Looked at in the browser app, light and dark, at phone and desktop sizes. Reconnect was pressed with a
  seeded Google account and opened its page with the confirmation.

## Remaining

- [ ] See the alert and a real notification on an iPhone. It needs the next app build, whose signing adds the
  Time Sensitive Notifications capability.
- X bookmarks and cloud storage are not covered: nothing the person waits for goes missing with them.
