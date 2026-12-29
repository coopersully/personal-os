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
- [x] The search over every workspace answers "invoice" from the index in production (2.3 s on December 28; it
  used to fail after 8 s).
- [x] Measured production again, December 27 9:36 PM to December 28 9:57 AM ET, 4,224 requests without health
  checks: half took under 25 ms and 95 of 100 under 120 ms (5,120 ms on December 25), with no server errors.
  Today's glance: 1.8 s typically, 3.0 s at most (4.7 s and 33.9 s). The only requests over 3 s were Mail searches.
- [x] Opened every workspace on Cooper's account in the Mac app, December 28. All of them load. Two problems:
  - Mail's own search box didn't use the index. "invoice" in the Inbox took about 30 s. It now reads the newest
    conversations for half a second, then looks the word up: 21 s to 0.65 s on the 51,000-conversation test copy,
    with the same results for every search tried.
  - The search results in the header had the page's own color and no edge, so they looked like a hole in Calendar.
    They are now drawn like a menu.
- [x] Tried on Cooper's account on December 28 (d0ad9acd). "invoice" in the Inbox answered in 2 s, not 30.
  "shipping" still took 5 s: reading the Inbox stopped after 0.5 s, then the index checked that word in all
  mail. Reading the whole Inbox takes at most 2 s, so the Inbox now gets 2.5 s before the index is asked.
- [x] Searched the Inbox for "shipping" with 853 live (Dec 28, Mac app): about 1 s, was 5 s.
- [x] Mail's search field lost letters when typing fast ("shipping" became "sipng"): it showed the address's
  text, which settles after each letter. It now shows what was typed until then, like Tasks and Accounts.
- [ ] Type quickly in Mail search in the Mac app once that is live.
- [x] Found why today's calendar takes 1 s and Today's glance 1.8 s. The queries for today's calendar take 61 ms;
  the rest was walking 39 repeating iCloud events from their first day, up to 13 years ago, and making new date
  formatters at each step. Old occurrences are now passed over and formatters are kept: 1.5 s to 0.06 s for 39
  such events in the cloud container. Mail's new-sender check read all conversations once per candidate (266 ms of Today); it
  now reads them once.
- [x] Opened again on December 28 (d0ad9acd): Today shows at once, Calendar in about 2 s from a cold start, and
  search results sit on a solid menu.
- The activity log takes 2.4 s because each page checks the whole log for late entries. It is rarely opened and the
  check is deliberate, so it stays.

## Opening Today and switching workspaces · December 29

Keep the first useful answer visible while a slow read finishes. Use the
[iPhone copy](../design/pages/today.md) only for its signed-in owner on the same day. On the
[web](../engineering/expo-web-migration.md), only the existing public export files qualify for reuse.

- [x] Mobile · Share an opening read across mount and focus and let it finish through the
  workspace fade. Keep an explicit refresh independent. Discard a saved day on an access denial
  and ignore an unreadable time zone. Skip the opening write of an unchanged copy, but retry
  after a failed write.
- [x] Calendar · Clear the saved day, including the headline, Next, list and drawing, when either
  Calendar read is denied. Discard an interrupted refresh and test a retry and a cold reopen.
  During an outage keep the events visible. Wait for both events and the calendar list before
  showing free time.
- [x] API · Use Mail's existing grant, health and reply rules without building setup and widget
  queues for Today. Rank and count all due items before formatting dates on the visible rows.
- [x] Web · Share concurrent requests for a public file. Return its stream while the worker
  saves it and use the network if cache storage is unavailable. Keep offline navigation on the
  offline page. A lost send response still requires checking the message before any new send.
- [x] Recovery · Exercise an interrupted file stream, a retry on reconnect and a later read
  without a connection. Check that an interrupted Mail send leaves the message locked until
  its status can be checked.
- [ ] Release verification · The delivery owner should check the signed iPhone build and web
  export on a slow connection. Compare launch and switch requests, inspect the public cache,
  and compare Today timings and source failures on equivalent traffic after rollout.

### Local measurements against `84469e6c0`

These fixtures measure query work and response delivery. They exclude device rendering and
production network latency.

| Workload | Before | After |
| --- | ---: | ---: |
| Cold Today, median to fresh data | 404 ms, 1 read | 404 ms, 1 read |
| Today with a 5-second copy | 403 ms, 1 read | 403 ms, 1 read |
| Today with a 45-second copy | 403 ms, 2 reads | 403 ms, 1 read |
| Switch with a stale read in progress | 585 ms, 2 reads | 403 ms, 1 read |
| Opening the same iPhone copy before refresh | 1 file write | 0 writes |
| Today’s Mail source, one Gmail account | 18 SQL statements | 8 SQL statements |
| Today CPU per call, 100 due items | 7.700 ms | 1.124 ms |
| Today CPU per call, 500 due items | 32.323 ms | 2.878 ms |
| One uncached public route file | 38.080 ms | 8.013 ms |
| Four simultaneous requests for that file | 37.447 ms, 4 downloads | 8.695 ms, 1 download |
| Warm read after a single download | 0.163 ms | 0.241 ms |

- Mobile used five paired TanStack Query runs with a 400 ms simulated GET, a 30-second stale
  interval and the 180 ms fade. The saved-file test counted writes in a mock iOS cache.
- API used Node 22.24, five warmups and 31 sequential calls at 10 AM New York time on December 7.
  The fixture split due items evenly between tasks and reminders. Mean process CPU fell as
  formatter construction dropped from one per item to one per call in that fixture. Responses
  matched. Wall times on the busy host varied, including an empty-day median of 0.171 to 0.261 ms.
  Drizzle statement counts came from an intercepted pool with a stubbed grant and warm sender
  signals. They do not measure PostgreSQL execution time.
- The worker ran in a Node 22 VM with 5 ms network and 25 ms storage delays, alternating versions
  for 21 paired samples. Medians include stream handling. Warm reads cost about 0.08 ms more.
  A request arriving during storage waits for that write before checking the cache.
