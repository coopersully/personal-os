# Account security

Outcome: a borrowed session or a guessed password is not enough to take someone's nohmi account.
Follows the [December 25 bug sweep](bug-sweep-2026-12-25.md). Cooper asked for the recommended options to be made.

## What a person sees

- [x] Profile asks for the password when the email changes, and only then. A wrong one says so and keeps the
      person signed in.
- [x] The address an account leaves gets an email saying so, if it had been confirmed.
- [x] The page a reset link opens has a **Disconnect my agents** switch. It is off, because most resets are a
      forgotten password and it stops the person's automations.
- [x] After too many wrong passwords, sign-in for that account says to reset the password or wait.
- [x] Reset emails arrive even if the first try to send one fails.

- [x] Connecting Google, Dropbox or X finishes in the account that started it. In a browser that is signed in,
      nothing changes. In one that isn't, a page offers **Open nohmi** or **Sign in here**.
- [x] Each person's block of the other is kept until they lift it themselves.
- [x] A late "could not attach that reply" text waits for quiet hours to end.

## How it works

- `account_emails` (migration 0287) holds reset links and email-change notices until they are sent. The
  request that asked is answered first; a job every minute retries. A reset link is dropped after an hour, a
  notice after three days.
- Disconnecting agents ends personal tokens, connected apps, their renewals and unfinished sign-ins in the
  same transaction as the new password.
- The wrong-password limit leaves the owner a way in: places already signed in, or a password reset.

- A provider's callback connects nothing. It hands the answer to `/settings/connections/finish`, and
  `POST /v1/connectors/authorization-attempts/finish` finishes it for the signed-in person who started. The
  iPhone app takes the same address through `personal-os://`, the Mac app through `nohmi://open`.
- `friendships.blocked_by_both` (migration 0298) keeps the second person's block beside the first's.

## Evidence

- `apps/api/src/cloud-storage/storage.integration.test.ts`, `connectors/authorization-service.integration.test.ts`
  and `app.integration.test.ts`: only the person who started finishes, and another account leaves it as it was.
- `apps/api/src/tasks/sharing-service.edges.integration.test.ts`: two blocks, lifted in either order.
- `apps/mobile`: `shell/finish-connection.test.tsx`, `links/opener.test.tsx`. `e2e/expo-account-journeys.spec.ts`
  opens the page signed out and signed in; it was also looked at in a browser at phone and desktop size.

- `apps/api/src/auth/account-email.integration.test.ts`: missing, wrong and right password; the notice through an
  outage; an unconfirmed address; a late reset link; the sign-in limit, its exception and its reset.
- `apps/api/src/auth/entitlements.integration.test.ts`: reset limits, and agents ended only when asked.
- `apps/mobile`: `profile-mounted.test.tsx` and `session-screens.test.tsx`. The reset page was also looked at
  in a browser at phone and desktop size.

## Could still fail in production

- An iPhone build from before this change can't change the email. It shows a message to update the app.
- If the process stops between sending an email and recording it, that email is sent twice. The later reset
  link is the one that works.

- X's answer lasts seconds, so a slow sign-in in the browser can mean starting the connection again.
- An iPhone or Mac app from before this change doesn't know the finishing address. **Sign in here** works.

## Left to do

- [ ] Connect a Google account from the iPhone app in production once, through **Open nohmi**.
- [ ] Reset a password in production once and see the email arrive.
