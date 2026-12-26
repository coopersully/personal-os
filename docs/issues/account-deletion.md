# Delete an account

Outcome: a person can erase their nohmi account and everything in it, from the app, without asking anyone.
Cooper asked for it on December 25, 2026, after the bug sweep found neither the app nor the API could do it.

## What a person sees

- [x] Settings, Security has **Delete account** under Sign out, on iPhone, the Mac app and the website.
- [x] The screen says what goes and what stays. It needs the words "delete my account" and the password.
- [x] A wrong password says so and keeps the person signed in. Deleting signs them out.
- [x] The privacy, terms and data pages point there instead of asking for an email.

## What it does

- [x] Every record the person owns goes in one step: all of it, or none of it.
- [x] Every session, personal token, connected agent and automation stops working at once.
- [x] Plaid, Google and X are told to end nohmi's access. A provider that is down is asked again, for 30 days.
- [x] A Google account that someone else also connected to nohmi keeps working for them.
- [x] Projects the person owned go for the people they shared them with. Projects they joined stay.
- [x] Finances-only accounts can delete themselves. Agents can't delete an account; only a signed-in person can.

## Decisions

- **No waiting period.** The two confirmations are the safeguard, and "erased" is true when the screen says it.
- **One thing is kept:** a number that texted STOP stays blocked, as a keyed fingerprint with no owner.
- **Access is queued, not called in line.** `credential_revocations` (migration 0286) is written in the same
  transaction as the deletion, so an outage at a bank can't block it or leave access behind.
- **App passwords** for iCloud and other mail can't be ended by nohmi. The screen says to remove them there.

## Evidence

- `apps/api/src/auth/account-deletion.integration.test.ts`: one row in every table, then none left after deleting;
  another person's Google access left alone; every QA fixture account; wrong password; retries, and giving up.
- `packages/connectors/src/{google.edges,plaid,x}.test.ts`: each provider's request, and access already gone.
- `apps/mobile/src/features/settings/delete-account.test.tsx`: both confirmations, the error and signing out.
- A local browser run on the demo account, filled with data: wrong password, then deleted in 0.3 seconds and
  back at sign-in with "Account deleted".

## Could still fail in production

- No real provider was called. The first real deletion is the first proof that Google, Plaid and X accept it.
- A failure prints `credential revocation: … will be retried` in the API log; nothing else reports it.
- Nothing tells the person if a provider still refuses after 30 days. The screen says they can remove
  nohmi there themselves.
- A bank sign-in that finishes in the same second as the deletion can stay open at Plaid.
- On a shared Google account, the last person to disconnect it instead of deleting their nohmi account
  leaves nohmi's access on at Google. Disconnecting has always worked that way.
- Ritual answers a Mac never synced stay on that Mac.
- Backups keep a deleted account until they expire, as the privacy page says.
- The iPhone and Mac apps need a new build to show the screen.

## Left to do

- [ ] Delete a throwaway account in production with a test Google connection, never a real person's account.
