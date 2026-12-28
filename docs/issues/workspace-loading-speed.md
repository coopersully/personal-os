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
| Mail search read every stored message for each word, with no text index, and ran past its 8 s limit on every search. The app asked Finances and Calendar only after Mail answered | 57,990 messages, 927 million characters; "invoice" took 9.3 to 15.8 s |

## Done

- [x] Mail's rule views apply the cheap limits first and read a body last. `mail-service.ts`, `mail-follow-up.ts`.
- [x] Migration 0293: indexes on `oauth_refresh_tokens (access_token_id)` and `mail_messages (received_at, thread_id)`.
- [x] JIT is off for the API's database connections.
- [x] The app asks once more, a second later, when a read is dropped, times out or gets a server error.
- [x] Mail search looks words up in a trigram index, `mail_messages_search_idx`. The API builds it once, in
  the background after it starts (`workspace-search/mail-index.ts`), because building takes longer than
  a deploy waits for a start.
- [x] A search too broad to finish answers from subjects, people and previews and says so. The app asks Mail last.

## Evidence

- A local PostgreSQL with 51,000 conversations, 59,000 messages and long bodies: Mail's glance went from
  1,310–1,530 ms to 118–180 ms, with the same answer byte for byte.
- On that database, with 4,800 transactions, 2,700 Finance reviews and 175,000 activity rows added, each
  route the workspaces load answered in under 0.35 s, one at a time.
- `mail-upkeep.integration.test.ts`, `data.test.ts`, `provider.test.tsx`, `rituals-mounted.test.tsx`.
- Mail search on 59,000 messages with 4.5 KB of text each: "invoice" went from 2,620 ms to 130 ms with the same
  conversations. "the", which is in nearly all of them, still takes about 3 s there.
- `workspace-search/service.integration.test.ts` covers the index build, a build cut short, and the shorter answer.
- First hour in production after the deploy (7:04 to 8:02 PM ET, 860 requests, little use): Today's glance 1.8 s, Mail's
  glance 0.43 s, 95 of 100 requests under 0.06 s, no server errors.

## Remaining

- [x] The search index was built in production on December 25, two minutes after the deploy (437 MB).
- [ ] Time Mail search in production once it always uses the index. Left to choose, PostgreSQL still read every
  message for "invoice" (11 to 12 s); made to use the index it took 0.26 to 0.53 s and found the same 823.
- [ ] Measure production again once this is live, with the same routes.
- [ ] Open every workspace on Cooper's account and time it.
