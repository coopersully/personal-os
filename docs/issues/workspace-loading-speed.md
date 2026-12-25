# Make workspaces load quickly on a full account

Outcome: every workspace opens quickly on Cooper's real account, and nothing stays empty. Cooper asked
on December 25, 2026: "Why are workspaces taking a long time to load? Some stuff doesn't load at all."

## What was wrong

Measured in production on December 25 (3:03 to 4:09 PM ET, 3,346 requests, read-only).

- `GET /v1/today/glance` took 4.7 s typically and 33.9 s at worst. It used more request time than any
  other route, and PostgreSQL has one CPU, so every other screen waited behind it.
- The iPhone app gives up on a read after 15 s and never asked again, so a screen caught in a slow
  spell stayed empty.

| Cause | Evidence |
| --- | --- |
| "Needs a reply" matched the unsubscribe pattern against whole email bodies of any age before applying its 30-day limit | 35,913 conversations walked, 2,498 qualify by date |
| "Waiting on" opened every conversation to read its newest message, though only 14 days count | 35,893 conversations |
| `oauth_refresh_tokens` had no index on `access_token_id`, which agent requests look up | 97 of the 104 billion rows the database ever read |
| PostgreSQL compiled these queries to machine code (JIT) on every run | 0.3 to 0.4 s of each slow Mail query |

## Done

- [x] Mail's rule views apply the cheap limits first and read a body last. `mail-service.ts`, `mail-follow-up.ts`.
- [x] Migration 0293: indexes on `oauth_refresh_tokens (access_token_id)` and `mail_messages (received_at, thread_id)`.
- [x] JIT is off for the API's database connections.
- [x] The app asks once more, a second later, when a read is dropped, times out or gets a server error.

## Evidence

- A local PostgreSQL with 51,000 conversations, 59,000 messages and long bodies: Mail's glance went from
  1,310–1,530 ms to 118–180 ms, with the same answer byte for byte.
- On that database, with 4,800 transactions, 2,700 Finance reviews and 175,000 activity rows added, each
  route the workspaces load answered in under 0.35 s, one at a time.
- `mail-upkeep.integration.test.ts`, `data.test.ts`, `provider.test.tsx`, `rituals-mounted.test.tsx`.

## Remaining

- [ ] Measure production again once this is live, with the same routes.
- [ ] Open every workspace on Cooper's account and time it.
