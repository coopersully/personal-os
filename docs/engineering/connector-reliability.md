# Connector Reliability

Provider integration code crosses three independent failure boundaries: the public HTTP edge, the
provider's network and API, and nohmi's durable projection. A connector is complete only when those
boundaries agree in application code, infrastructure, tests, and operations.

This document specializes the repository-wide
[`external-boundary-reliability.md`](external-boundary-reliability.md) standard. Complete that
standard's boundary record first; the rules below add connector-specific lifecycle, transport, and
test requirements.

## Current production and capability recovery

The current production runtime is the Mac mini / dedicated Colima stack documented in
[`deploy/mac-mini/README.md`](../../deploy/mac-mini/README.md).
The optional [Grafana Cloud package](../../deploy/observability/README.md) supplies container resource
history, sanitized event logs and public probes once an operator creates a stack and activates it.

Calendar and Mail maintain independent success/attempt timestamps, failure counts, recovery and
next-due times. A failed capability must not suppress its healthy sibling. Automatic and notification
syncs respect failed-capability backoff/reconnect state; explicit sync can retry immediately.
Day-old automatic failures surface service attention while retries continue. IDLE is a wake-up
signal; only the fenced authoritative sync updates capability/account health. UI, notification
subscriptions, review tasks and Calendar stewardship use the relevant capability's state, with
legacy account fallback until a capability has been observed.

Google 403 reasons distinguish quota retry, missing-scope reconnect and operator/configuration
failures. A generic Apple 403 is not sufficient evidence of revoked credentials. Google refreshes
during synchronization persist before the next API request, including when that request later fails.

Google external OAuth apps in **Testing** issue refresh tokens that expire after seven days
for these scopes ([Google token lifecycle](https://developers.google.com/identity/protocols/oauth2)).
Identify the project used by production's client ID, switch its audience publishing status to
**In production**, and reconnect affected accounts. Keep development/testing in a separate project.
Publishing and verification are distinct: unverified sensitive/restricted access retains warnings
and user caps; finish the applicable verification before broader release. Personal-use exceptions
may apply, but being open source does not itself establish an exception
([audience settings](https://support.google.com/cloud/answer/15549945),
[verification exceptions](https://support.google.com/cloud/answer/13464323)).
Code cannot extend provider-issued token lifetime. Apple's app-specific passwords are separate:
changing/resetting the primary Apple password revokes them
([Apple app-specific passwords](https://support.apple.com/en-us/102654)).
Confirm the actual provider failure before replacing credentials. After deploying this recovery
change, explicitly retry existing stopped connections once: migration does not silently restart
accounts already marked reconnect. Reconnect accounts whose credentials are expired or revoked.

## Ending access when an account is deleted

Deleting an account writes each Google, Plaid and X credential, still encrypted, to
`credential_revocations` in the same transaction that erases the person. The API's one-minute scheduler
claims up to ten due rows with a five-minute lease, asks the provider, and deletes the row on success or
when the provider says the access is already gone. Failures back off to six hours. After 30 days the row is
erased and counted as given up in the API log. A repeated request is harmless at all three providers.
Google ends the whole grant, so a Google account that another person also connected is left alone. That is
checked when the account is deleted and again before each request. Hosts:
`oauth2.googleapis.com`, `api.x.com` and the configured Plaid host, all already used for connecting.

## Closing Google data to agents

`GOOGLE_AGENT_ACCESS_WITHHELD=true` on the API stops agents reading or changing Mail and Calendar on any
account where Google supplies them. It is off by default. It exists for Google's
[Workspace AI Tools Addendum](https://workspace.google.com/terms/ai-tools/), enforced from
February 1, 2027, which requires tools that retrieve user data for an AI model to go through Google's own
MCP servers. nohmi syncs over the ordinary Gmail and Calendar APIs.

- A Google account with Mail on closes Mail; one with Calendar on closes Calendar. The whole workspace
  closes, including iCloud, IMAP and nohmi's own calendar, because agent reads are checked by scope and
  not by provider.
- `audit:read` closes too: Activity records carry copies of events and messages.
- The check runs on every agent request, so it applies to existing connections and needs no reconnect.
  A scheduled agent with an exact grant keeps reads only while it is narrowed.
- `get_nohmi_context` lists `access.withheldWorkspaces`, and refusals say that reconnecting won't help.
- Sync, the app, notifications and the person's own sessions are unchanged.
- It does not erase what agents already wrote from Google data: memories, tasks, run summaries and chat.

To turn it on, set the variable in the API environment and restart the API. Turn it off the same way.

## Interactive boundary

The Mac Mini's nginx gateway behind Cloudflare Tunnel uses 60-second proxy read and send timeouts.
Every provider HTTP request and initial socket connection uses a 15-second timeout so the API
retains time to persist a result and send a structured response.

A connection endpoint or OAuth callback may:

1. validate user input or one-time OAuth state;
2. exchange an authorization code;
3. load only the minimum profile needed for a stable provider account identity;
4. encrypt and persist credentials and the account; and
5. respond or redirect.

It must not wait for source discovery, provider pagination, an initial full sync, projection, a
backfill, or retries. Those operations start only after the account and its initial durable sync
trigger commit together. Connector callbacks do not launch in-memory fire-and-forget sync work.

## Browser authorization outcomes

Google and X authorization starts use a random hashed state and S256 PKCE. The encrypted verifier,
exact redirect URI, selected capabilities, safe return path, and thirty-minute expiry live in one
durable attempt row before the browser leaves nohmi. Finishing claims that attempt atomically and is
idempotent under provider or browser replay. An authenticated outcome read atomically closes a
processing claim that outlives its two-minute provider window, so process loss becomes a retryable
failure instead of leaving the browser pending indefinitely.

Token exchange uses the redirect URI stored with that authorization attempt. An in-flight callback
therefore remains valid while a rolling deployment changes the configured URI for new attempts.

A callback knows no signed-in person, so it claims nothing. It returns a `303`, with cache disabled
and a no-referrer policy, to `/settings/connections/finish` with the provider's one-use answer: its
state and either its code or its error code. A malformed callback goes to the fixed
`restart_required` result instead. That address is the only one that carries an answer, and neither
the gateway nor the web server logs it.

The app then finishes through `POST /v1/connectors/authorization-attempts/finish`. The attempt is
claimed only for the signed-in person who started it; anyone else gets a `404`. The answer to that
request is an allowlisted nohmi path with an opaque attempt UUID. Provider error text, response
bodies, scopes, identities and PKCE material never enter a redirect, public response, account
description, or log. Authenticated clients can read only the provider, status, retryability, and
connected account UUID for their own attempt for twenty-four hours.

Google enables a selected capability only when the token response contains every authority needed
for that capability. Partial consent closes as `permission_incomplete` without creating, changing,
or downgrading an account. Successful account persistence, cleared health, immediate sync
eligibility, closed authorization outcome, and initial trigger share one transaction.

Enabled notification configuration fails startup unless Gmail's OIDC audience and Calendar's
webhook URL are the exact HTTPS notification routes on the configured API origin.

Gmail matches a normalized mailbox identity by its current keyed digest. A successful renewal
persists that digest and clears the superseded digest field so the supported transition release
can still receive notifications after a rollback. Before enabling the current-only receiver,
measure active and renewing Gmail subscriptions without the current digest, including rows under
renewal. The expected count is zero. If the count is higher, keep the transition release serving
until renewal or authenticated notification populates the missing digests. Verify the serving and
rollback revisions before switching and recheck the aggregate count after rollout. Real Gmail
delivery requires an authorized active subscription and is verified separately from HTTP health.

An app-password connector can only validate credentials by contacting the provider. It therefore
persists a pending account first and performs verification as the first asynchronous sync. A failed
verification keeps the account available for scheduled repair. Only positive provider
authentication evidence becomes `reconnect`; socket, TLS, timeout, and unknown Apple failures stay
automatic retries.

## Mail ingest events

Mail projection writes a durable `mail_ingest_outbox` row in the same transaction that first stores
a new inbound message, for every mail provider. Other workspaces consume
`MailMessageIngestedEvent` from that outbox instead of reading Mail tables; see
[`mail-ingest-events.md`](mail-ingest-events.md).

## Durable health and scheduling

Every non-local Calendar/Mail account stores a safe failure code/category, recovery owner,
consecutive failure count, last attempt, and next due time. `sync_error` is short nohmi-authored copy;
provider response bodies and unknown exception messages never populate it.

- A successful account is scheduled again five minutes after completion.
- Automatic and operator-owned failures retry after one, five, fifteen, then sixty minutes with
  deterministic jitter. Provider `Retry-After` can lengthen that delay up to 24 hours.
- Reconnect failures have no next due time and resume only after authorization is repaired.
- Shutdown interruption becomes due immediately. A claim older than the thirty-minute lease can be
  recovered by another scheduler pass.
- Each one-minute scheduler pass selects Calendar-only and/or Mail-enabled due accounts, caps the
  batch, and uses a fixed worker pool. Claim generation and claim ID fencing prevent duplicate
  projection when scheduler passes overlap.
- Initial connections and low-latency change signals coalesce by account in
  `connector_sync_triggers`. The scheduler drains claimed triggers through the same fenced sync
  engine before ordinary due-account reconciliation. A trigger arriving during a sync survives
  completion; newly failed work is released for retry. When every runnable capability succeeds,
  consume the notification even if a sibling is waiting for reconnect or retry backoff. Preserve
  that sibling's health and scheduled retry deadline; a skipped capability does not increment
  account failure counts or emit another sync failure. If work performed now fails, its failure
  takes precedence over a sibling's cached error. The five-minute schedule remains authoritative
  if every change signal is delayed or absent.

Google Mail uses Gmail history IDs and Google Calendar uses opaque sync tokens. iCloud Calendar
uses WebDAV `sync-collection` only when the collection advertises it; an invalid opaque token
restarts one bounded tokenless collection sync so the replacement token remains incremental, while
unsupported or malformed reports fall back to a controlled full reconciliation. Provider cursors
are opaque, bounded, and committed inside the same fenced projection transaction as their changes.
Gmail's [current quota contract](https://developers.google.com/workspace/gmail/api/reference/quota)
charges 120 units for each full-thread read against a 6,000-unit per-user-per-project minute.
Bootstrap lists 25 conversations at a time, including spam and trash, and retains the next page
token. A page is one batch, so history is checked for new mail at least every second pass, unless a
burst of more than 25 changed conversations is still draining. Bootstrap and incremental bursts fetch at most
25 full threads per pass.
A bounded, versioned opaque cursor retains the history fence, remaining IDs, recent page hashes
for cycle detection, confirmed arrivals and a 65-second not-before time. The terminal batch retains that
cooldown too, so manual or push requests cannot immediately start another expensive batch.
Expired raw Gmail history IDs still trigger a bounded bootstrap. Malformed internal continuations
fail closed rather than becoming provider history IDs.

Before any Google Mail provider read, the API reserves a 65-second attempt cooldown in existing
capability health under the account/credential claim fence without advancing the mail cursor.
Every caller, including manual and triggered requests, honors that reservation after transient
failure, projection rollback, or process interruption. Failed attempts retain the persisted retry
deadline for every caller, including a provider's longer rate-limit deadline. Shutdown renews the
cooldown from interruption time before releasing the claim, even after a long Mail attempt.
Each projected batch and continuation then commit together under that same fence. A mailbox, star
or read change confirmed after the provider read began outranks that read, unless the read brings a
newer message. Reading an unchanged conversation keeps its revision, so open lists and prepared
replies stay valid. Pending Mail
health remains `syncing` and schedules the next ordinary five-minute pass; it emits progress rather
than completion. It retains its previous success timestamp unless the pass is `caughtUp`: every new
message was read and only older history is left. The new timestamp commits with the batch. A
rolled-back batch never records it, and settling a failed rule handoff restores the old one. IMAP makes no such claim during a history pass unless opening the folder
reports UIDNEXT; after a changed
UIDVALIDITY, mail beyond the newest 25 counts as history. A caught-up pass records success, so a long import
never reports the inbox as stopped; `historyCoverage` stays `partial` until the import ends. A cooldown-only pass
performs no provider reads and does not reconcile mailbox membership. Partial bootstrap never
clears previously imported conversations. After draining a listing page, Gmail checks history before starting the next one. A live burst
keeps the older page token until every queued live ID commits. A message first cached by a
historical read can still be announced by its later messagesAdded record, subject to the durable
outbox deduplication key. Every Gmail history refresh carries explicit eligible additions, including
an empty list for a label-only change. Project the full conversation and reconcile existing
Calendar evidence. Only eligible additions create deliveries, desktop activity or new intakes.
Rules require an eligible addition matching the latest message used for the rule. Initial
listings and IMAP retain their existing insertion behavior. A legacy history fence triggers a one-time traversal without replaying
the original window as fresh mail. An expired listing page restarts only the
listing. The retained history fence must be checked even if the new listing fits in one page.
Mock tests establish these bounds and recovery semantics. Other consumers of the same user's
Google project quota can still cause a real rate-limit failure; deployed continuation and freshness
must be checked separately before claiming production recovery.

IMAP and iCloud inspect each selectable folder under its own lock. A pass fetches at most 25
messages per folder, counting down from a fixed sequence bound. New arrivals append within a
UIDVALIDITY epoch. Expunges can cause overlap, so projection upserts by folder, epoch and UID.
New arrivals get a separate checkpoint while older pages remain pending. If expunges shift a
new UID into a historical page, only the next live read may insert it. A durable refresh marker
keeps coverage partial until that read, including when UIDNEXT is missing. Changed UIDVALIDITY
restarts only that folder. A missing source or short page fails the pass without advancing the
checkpoint. A legacy CONDSTORE fingerprint cannot suppress the first historical traversal.

An IMAP message gets a new UID when it moves. A flag change or a move back, such as Undo after an
archive, finds the message by its Message-ID in the folder it went to. A message that is nowhere
fails as not found.

A folder that holds fewer messages than its arrivals explain lists every UID it still has, and a
folder that was never compared does so once. The projection takes a stored conversation whose UID is
gone out of its folder and clears its star and unread mark. One that left Trash, Spam or Drafts is
deleted. Other copies stay readable, because tasks can point at them. A failed or short list proves
nothing, so the folder is compared again after its next change.

Historical pages project searchable threads, messages and attachment locators in the same
transaction as the checkpoint. They reconcile existing Calendar evidence when attachments
change or disappear. Only a complete conversation can establish a missing source message.
Historical reads never create an intake, trigger rules, enqueue deliveries or raise desktop
alerts. Mail setup distinguishes unknown, partial, stale and traversed history per
account. Traversed means the listing was exhausted. It does not prove original bytes, deletions,
independent counts or completeness of a live mailbox. The capability matrix reflects stored
grants, installed adapter methods and folder roles. Local drafts and snooze need no provider
operation. Live throttling, changes during paging and provider-specific folder behavior require
separate non-destructive verification.

Gmail and Calendar watches renew durably before expiry. iCloud IMAP IDLE sessions are bounded
change signals only; they never replace the authoritative five-minute reconciliation.
Plaid transaction webhooks and Finance app opens are change signals of the same kind: a verified
webhook or a stale app open only makes an Item due, and the fenced claimed sync remains the only
writer. The six-hour Plaid poll stays authoritative; see "Plaid transaction webhooks and sync on
open" in [`external-boundary-reliability.md`](external-boundary-reliability.md).

## Mail checkpoint rollback

**Before merge**, the Mail team and release owner must verify source compatibility and
rehearse checkpoint recovery. The [Mac controller](../../deploy/mac-mini/continuous.md)
can deploy a verified main ancestor. Complete these source checks before that point.
Normal deployment continues through the existing controller.

1. Inventory deployed API, web and MCP image IDs, proposed source revisions, the schema,
   migration ledger, Mail profile writers, manual and scheduled sync, push and IDLE triggers,
   active claims, outbox producers and drainers, and Finance discovery, scan and consumer
   versions.
   Count checkpoints by provider, format and partial or terminal state, pending leases and
   queued event versions. Keep account data, cursors and credentials out of reports.
2. Pin a forward recovery source on the supported API baseline retaining the readers
   below, current schema compatibility, rule approval checks, saved-view preservation and
   [Finance provenance checks](#mail-authentication-and-finance-discovery). The
   [API](../../apps/api/src/app.ts) starts background work. Replacing a standalone sync
   worker cannot isolate older code. Keep compatible web, API, MCP and consumer versions
   together. Run the [offline rehearsal](#offline-reader-rehearsal) and check that the
   candidate and pinned source agree on progress and evidence. Leave financial alerts off.

**Release-owner hold only.** The preserved database inventory may wait until after
merge only if the release owner confirms that all production writers are stopped
and the controller is explicitly disabled. Before merge, record deployed image IDs,
installed and proposed versions for every reader and writer above, both schemas and
migration histories, and actual counts for every category in step 1 from populated
isolated fixtures under both histories. Complete the offline tests and pin the
compatible recovery source in step 2. Mark the deployed ledger and counts **unknown**
until verified. Never infer zero from stopped services or fixture results.

Before re-enabling the controller, restarting services, deploying, recovering or
allowing new writes, the release owner must obtain the actual redacted inventory
of the preserved state, including the applied ledger and all step 1 counts,
reconcile it with the reviewed versions and sign off on compatibility. This hold
authorizes no operations. Restoring production also requires the
[notification flood guardrails](../issues/notification-flood-guardrails.md) to
merge and Cooper to explicitly agree to the restart. All deployment and recovery
controls still apply. Ordinary live deployments require the actual inventory
before merge.

**Normal deployment.** Before new checkpoint writes, the [controller transaction
and maintenance procedure](../../deploy/mac-mini/continuous.md#transaction-maintenance-and-recovery)
(lines 136–165) quiesces ingress and application writers, checks database connections
and creates a local age-encrypted backup. All old readers must drain in this transition.
There is no automatic downgrade after new writes. A blocked switch requires attended
recovery. Preserve the backup, operation lock, activation and previous/next configuration
receipts.

**Attended recovery only.** Before starting a replacement against live state, verify the
exact image IDs and build provenance against the admitted reader source and current schema.
Exercise the deployed and recovery API artifacts on isolated database copies with synthetic
providers and outbound effects blocked. Feed partial and terminal checkpoints to recovery,
then resume the current version from recovery output. Require retained progress, one live
delivery, zero historical deliveries, no unverified Finance actions and unchanged durable
IDs. Verify backup readability privately and recheck image IDs before restarting. Block
recovery on drift, lost progress, unexpected resets, duplicate effects or changed
authentication. Preserve the failing inputs and latest consistent database state, including
projection, checkpoints, leases, delivery receipts and outbox together. Reconcile in-flight
effects before restarting with the admitted compatible build. Verify continuation, health,
queue counts and one new arrival before restoring ingress. Do not clear cursors, strip
fields or rewind the database to retry. If restoration is necessary, restore to an isolated
copy and reconcile post-backup writes and provider receipts before any attended cutover.
The [retained prior images](../../deploy/mac-mini/continuous.md#docker-disk-headroom)
(lines 190 onward) can be incompatible even with unchanged tables. In particular,
`e13cae99f` rejects the new Gmail fields under the same v1 prefix and treats IMAP v2 as
absent. Never manually start that API against upgraded checkpoints.

### Offline reader rehearsal

The first offline replay at `eb52fd3c4` included the empty-sync approval repair and
preserved the connector readers from `933a8dfdf`. These are historical results only.
A squash can remove both revisions from main. The allowlist below covers the integrated
readers, projection, rule validation, profile preservation and Finance gates directly.

**Before merge**, use a clean checkout of the integrated candidate and export its full
commit as `RELEASE_SHA`. Insert `--source-only` immediately before `<<'NODE'` in the first
line below. This local fixture mode checks Git objects only. It cannot admit an image.

**Before attended recovery**, run the block unchanged in a full clone with the verified
project remote. Use the reviewed allowlist from main. Obtain the following exports from
the trusted private release record for the proposed replacement. Cross-check them with the
[clean archive build](../../deploy/mac-mini/build.mjs) and controller transaction before
running the check. The controller removes its temporary build manifest, so retain the
revision and immutable image ID from the recorded release configuration.

- `RELEASE_SHA` is the exact 40-character merged main revision that produced the API image.
  Do not substitute the current tip, a branch head or a pre-squash commit.
- `API_IMAGE_ID` is the matching `images.api` SHA-256 image ID from that record. Never
  derive the expected ID from a mutable tag or the image under test.
- `RELEASE_CONFIG` points to the proposed private configuration with its dedicated
  Colima socket. The revision, image ID and inspected revision label must all agree.

```sh
node --input-type=module - <<'NODE'
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";

const { RELEASE_SHA: sha, API_IMAGE_ID: image, RELEASE_CONFIG: config } = process.env;
const args = process.argv.slice(2);
const local = args.length === 1 && args[0] === "--source-only";
assert.ok(local || args.length === 0, "Unexpected arguments");
const run = (cmd, ...args) => execFileSync(cmd, args, { encoding: "utf8" }).trim();
const git = (...args) => run("git", "--no-replace-objects", ...args);
assert.match(sha, /^[0-9a-f]{40}$/);
if (!local) {
  git("fetch", "--no-tags", "origin", "refs/heads/main:refs/remotes/origin/main");
  git("merge-base", "--is-ancestor", sha, "refs/remotes/origin/main");
}
assert.equal(git("rev-parse", "--verify", sha + "^{commit}"), sha);
const allowed = {
  "packages/connectors/src/google.ts": "3dcc37984998a524cd389592a723100ae52eb95b",
  "packages/connectors/src/icloud.ts": "bc134af09d95588b165ff66512054724a3f21af5",
  "packages/connectors/src/imap.ts": "acb93dc3e8b61f1e0422dd7fab14867a67405988",
  "apps/api/src/connectors/service.ts": "79c5ae51d44a8620f60b268ac11a50ed03160268",
  "apps/api/src/mail/service.ts": "c58c62c4aea3a472cb6d07a26185c30c4482a50e",
  "apps/api/src/mail/managed-service.ts": "b65eb39fe171c836308bf047fd1dc8023a957d92",
  "apps/api/src/mail/ingest-outbox.ts": "9773ef813f4513b85baa17d53d4ee0b93d5d5118",
  "packages/domain/src/mail-ingest.ts": "8b7214454cdd83a5ba59e71ee5652685c82929bf",
  "packages/domain/src/finance/mail-accounts.ts": "93d8f110c2e993fc11c0f82e85c2ee2f4eecbdfc",
  "apps/api/src/finance/mail-accounts-service.ts": "d487bace1038f1a4ab9519e9aa30e946eaf9cb31",
};
for (const [path, blob] of Object.entries(allowed)) {
  assert.equal(git("ls-tree", sha, "--", path), "100644 blob " + blob + "\t" + path, path);
}
if (local) {
  console.log("Source fixtures only. Image provenance unchecked.", sha);
} else {
  assert.match(image, /^sha256:[0-9a-f]{64}$/);
  const release = JSON.parse(readFileSync(config, "utf8"));
  assert.equal(release.revision, sha);
  assert.equal(release.images.api, image);
  assert.match(release.dockerHost, /^unix:\/\//);
  const result = run("docker", "--host", release.dockerHost, "image", "inspect", image,
    "--format", '{{.Id}} {{index .Config.Labels "org.opencontainers.image.revision"}}');
  assert.equal(result, image + " " + sha);
  console.log("Source and API image identity match. Isolated replay still required.", sha, image);
}
NODE
```

Missing evidence, drift or a nonzero exit blocks recovery. Review any changed readers,
dependencies, lockfile, schema and migration ledger before refreshing this allowlist.
Never copy hashes from an unreviewed replacement to make it pass. The Dec 22, 2026 refresh covers
PRs 718, 727 and 732: checkpoint formats are unchanged and no migration since touches Mail tables. The check establishes
identity only. Complete the isolated recovery rehearsal above before starting live work.

Run the [checkpoint fixtures](../../packages/connectors/src/mail-checkpoint-rollback.test.ts)
from the clean source under review. They compare actual writer bytes with fixed samples
and start fresh matching readers. PostgreSQL checks cover historical suppression, legacy
event downgrade and queued discovery separately.

```sh
pnpm exec vitest run packages/connectors/src/mail-checkpoint-rollback.test.ts --maxWorkers=1
pnpm exec vitest run apps/api/src/mail/ingest-outbox.integration.test.ts \
  apps/api/src/finance/mail-accounts-service.integration.test.ts \
  -t 'integrates historical suppression|keeps old queued discovery|replays a historical unproven' \
  --maxWorkers=1 --testTimeout=30000 --hookTimeout=240000
```

## Provider transport inventory

| Capability | Host or class | Protocol | Production egress |
| --- | --- | --- | ---: |
| OAuth and provider APIs | Google, X, Plaid, Pinterest, weather, Resend, Claude routine fire | HTTPS | TCP 443 |
| iCloud Calendar | `caldav.icloud.com` | HTTPS/CalDAV | TCP 443 |
| iCloud Mail read and projection | `imap.mail.me.com` | IMAP over TLS | TCP 993 |
| iCloud Mail authorized draft delivery | `smtp.mail.me.com` | SMTP submission with STARTTLS | TCP 587 |
| Plaid webhook ingress | Plaid to `/v1/webhooks/plaid` via Cloudflare Tunnel | HTTPS | inbound 443 (tunnel) |
| Generic IMAP mail (Fastmail, Yahoo, custom) | Person-supplied public host | IMAP over TLS or required STARTTLS | TCP 993, 143 |
| Generic IMAP draft delivery | Person-supplied public host | SMTP over TLS or required STARTTLS | TCP 465, 587 |

### Generic IMAP boundary

Generic IMAP reuses the iCloud mail paths (bounded sync, IDLE, flag and move write-through, SMTP
submission) with the person's own servers and an app password, under `imap_*` failure codes and the
`imap_mail_idle` subscription kind. Because the host is person-supplied:

- Only IMAP ports 993/143 and SMTP ports 465/587 are accepted, always with TLS or required
  STARTTLS. Host names only: IP literals and `.local`/`.internal`-style names are rejected.
- Before every connection the host is resolved once and every answer must be a public unicast
  address; the socket is pinned to that address while TLS verifies the configured name. A
  private, loopback, link-local, CGNAT or other reserved answer is a configuration failure.
- Connect and test sign in to IMAP and SMTP before anything is stored; a rejected login stores
  nothing. Both routes need a verified email and allow ten attempts per owner per five minutes.
- Production egress must allow outbound TCP 993, 143, 465 and 587 to arbitrary public hosts.
  Tests do not prove a given provider's STARTTLS behavior, app-password policy or IDLE support.

The signed-in Mail workspace may submit a durable, human-confirmed plain-text draft. A scoped MCP
agent may submit an exact observed draft revision only with `mail:write`, `mail:execute` and enabled
review bypass. Google uses Gmail HTTPS with explicit `gmail.send`; iCloud requires STARTTLS before
authentication and uses bounded authenticated SMTP submission. Autonomous maintenance does not
compose or send messages. An ambiguous provider result is never automatically retried and becomes
a visible reconciliation state; the same explicit execution authority permits agent reconciliation.

For a production transport change, verify egress from the Mac runtime over the exact protocol
and port. `pnpm lint` checks the shared timeout, iCloud transport settings, and API push guards.
Google OAuth credentials and provider gates are configured in the private Mac runtime files.
Use bounded, sanitized connector diagnostics to verify delivery, renewal, and reconciliation.

## Implementation rules

- Use `providerFetch` for outbound HTTP unless a provider SDK exposes no fetch hook. Configure that
  SDK's connection, greeting, and socket timeouts explicitly instead.
- Keep one provider request bounded even when a later background workflow paginates over many
  requests.
- Persist refreshed OAuth credentials before using them in subsequent sync provider requests.
- Classify provider failures before persistence or public response. Google/X HTTP handling may use
  status and bounded `Retry-After`, but must discard the response body.
- Record only the safe classified failure on the durable account before returning a structured
  `AppError` from sync.
- Do not log authorization codes, tokens, app-specific passwords, encrypted credentials, or raw
  provider payloads.
- Emit connector sync/subscription/notification/trigger events through the allowlisted request-log
  shape with safe category/code, timing, and status only. Never add account email, mailbox identity,
  channel/resource ID, provider token/message/body, or provider text dimensions.
- Treat local mocks as behavior tests, not production-connectivity evidence.

## Required tests and review

For a changed connection flow, test that provider discovery and sync have not run when the
connection method returns, then invoke the sync path explicitly and verify its projection. Exercise
a provider failure and verify that the durable account remains with `syncStatus = error`, typed
recovery, and no raw canary. For a
callback that needs an unavoidable provider exchange, use a deferred bootstrap provider response
to prove the browser redirect does not wait for discovery.

Before approval, answer all of these from the boundary record and diff:

- Does the connect or callback path stop after durable identity and credential persistence?
- Can every provider request or socket fail before the edge timeout?
- Does production egress allow every protocol and port referenced by the connector?
- Does asynchronous work report success or failure durably and have a retry path?
- Do focused tests cover the response boundary and the degraded provider path?
- Do Calendar-only, Mail-only, automatic retry, reconnect, and stale-claim fixtures prove bounded
  due selection and overlapping scheduler safety?
- Which non-destructive production-equivalent check proves the exact granted capability, rather
  than only the presence of a credential?
- Do deployment and architecture docs describe any changed durable behavior?

## Finance setup look through Mail

Finance setup's Missed accounts page looks through connected Mail for bank and card accounts that
aren't linked. The setup request only queues the look; the API's 30-second scheduler (and a wake
when a look is queued) does the provider reads.

| Concern | Answer |
| --- | --- |
| Capability and owner | `finance_mail_scan_runs` (migration `0182`) holds one look per person: `queued`, `running`, `done` (at least one mailbox finished) or `failed` (every mailbox failed), with per-mailbox state, messages examined, an estimated total, bodies opened, a resume cursor, failure kind, consecutive transient attempts and a provider hold. `apps/api/src/finance/mail-accounts-service.ts` owns it; `scanMailboxPage` in the connector service is the only provider path. |
| Authority | The mailbox's existing Mail grant: Gmail `gmail.readonly` through stored OAuth credentials, iCloud IMAP through its app-specific password. A mailbox switched off or removed mid-look stops with `unavailable`. |
| Transport | Gmail HTTPS (TCP 443) through `providerFetch` with the shared 15-second per-request timeout; iCloud IMAP over TLS (TCP 993) with the existing connection and socket timeouts. One page has a 45-second deadline. |
| Time and capacity | Lookback one year from the look's start. A page reads at most 100 headers; a pass reads at most two pages per mailbox; passes are at least 30 seconds apart. Gmail list and get each cost 5 quota units, so one Gmail mailbox stays near 2,000 units a minute at most, inside the per-user limit the Mail sync shares. Gmail metadata and body reads run five at a time, refreshing the token once per batch. iCloud searches subjects in one OR and sender domains fifteen to a search, keeps at most 2,000 UIDs per folder, reads envelopes first and skips a body over 1 MiB. Each mailbox stops at 2,000 headers or 300 opened bodies. |
| Commit point | `POST /v1/finances/setup/mail-accounts/scan` commits a queued run (or returns the open one, serialized by an advisory lock and a partial unique index) and returns. Each page's progress, cursor and finds commit in one transaction fenced by the lease claim, which also renews the lease. |
| Delivery semantics | A claim sets a random claim ID and a two-minute lease; every write checks it. A run interrupted by a crash or deploy is claimable once its lease expires and resumes from the last committed Gmail page token or IMAP folder, UIDVALIDITY and UID. A page read but not committed is read again; finds upsert by institution and last four, so replay can't duplicate them. A changed UIDVALIDITY restarts that folder. |
| Degraded behavior | `reconnect` and operator failures stop that mailbox at once; transient failures wait 30 seconds, two and five minutes (or the provider's `Retry-After`, up to fifteen minutes) and stop after four. One failing mailbox never fails the others. iPhone names a failed mailbox in one Sonner error and offers Try again or Skip only when every mailbox failed. |
| Recovery and observation | The scheduler retries; Try again starts a new look. Failures log `mail_search_failed` on `/internal/connectors/mail/scan` with account ID, category and disposition only. Run rows hold counts and cursors, never message content. |
| Evidence | PostgreSQL integration tests cover idempotent start, paging, lease-expiry resume, per-mailbox failure isolation, retry holds, limits and stored fields; connector tests cover metadata-first Gmail reads, credential refresh, iCloud sender search, cursor resume, UIDVALIDITY restart and closing the IMAP connection. None of this was exercised against real Gmail or iCloud. |

What could still fail in production with every test green:

- Gmail quota: another client on the same Google project, or the Mail sync during a bootstrap,
  can push the user past the per-minute limit; the look then waits and may give up on that
  mailbox after four attempts. `resultSizeEstimate` can be far from the real count, so "about"
  totals can be wrong until the mailbox finishes.
- Token refresh: a revoked or expired refresh token (including seven-day Testing-mode tokens)
  stops Gmail with `reconnect`. A refresh is saved before the next request uses it, but concurrent
  refreshes inside one batch are possible if a token expires mid-batch.
- iCloud IMAP: Apple can throttle repeated searches or long OR chains, reject a FROM search, or
  close connections; each page reconnects and repeats its searches. Large mailboxes may hit the
  per-folder UID cap, so the oldest matches in a busy year are skipped.
- Lease timing: a page that outlives the two-minute lease (for example a slow IMAP fetch close to
  its socket timeout) loses its claim; its progress is discarded and the page is read again by the
  next pass. Scheduler clocks are the API host's clock.
- Recognition: mail from a bank's third-party sender domain, a domain not on the reviewed list, or
  a forwarded statement is not opened. A Plaid institution URL can name a marketing domain that
  differs from the bank's mail domain.

## Finance host continuation boundary

Finance host setup binds a local schedule identity to one owner's live `finances:maintain`
authorization connection. OAuth refresh preserves that connection identity; reconnecting creates a
new grant. The host owns cadence and availability. Codex uses its externally configured recurring
invocation; Claude Code uses a user-configured routine API trigger. An encrypted routine bearer
credential authorizes that trigger only and never grants Finance authority.

The [official routine fire API](https://platform.claude.com/docs/en/api/claude-code/routines-fire)
was rechecked on 2026-10-09. The adapter posts only local schedule and continuation identifiers to
the fixed HTTPS endpoint, with redirects disabled and the shared 15-second provider timeout. A
bounded response may confirm creation of a host session; it does not confirm financial completion.
The experimental API has no idempotency key. A durable `submitting` claim precedes transport;
timeouts, malformed responses, and server errors remain unconfirmed and are never fired again
automatically. Explicit rejection is visible as unavailable. The saved answer remains authoritative,
and the original host can still poll its pending continuation and resume its persisted run.

Before transport, a second transaction rechecks the unchanged schedule, live grant, pending answer,
and shutdown state. It holds schedule and grant locks through the bounded handoff, so revocation
that commits first prevents the fire. Finance continuation separately validates its exact accepted
answer and source, then links one case-scoped canonical maintenance run in the same transaction.

Local PostgreSQL and mocked-provider tests prove ownership, durable claims, crash-safe replay,
answer retention, bounded discovery, and degraded outcomes. They do not prove third-party account
entitlement, unattended tool permissions, actual scheduler availability, or measured latency and
usage. Those require separate Codex and Claude release trials under the Finance MVP acceptance
contract. `FINANCE_SMS_ENABLED` defaults to false; enabling it is a production configuration change.

Ordered Finance reconciliation failures retain only fixed stage identifiers and validated failed-operation counts in operational diagnostics. Later phases still run; provider exception text, credentials and message content are excluded.


## Mail authentication and Finance discovery

Mail origin verification consumes `MailAuthenticationEvidence` only from an established receiving-provider trust boundary. A recognizable authserv-id, header order or a raw header returned by a provider API is insufficient provenance. Current Gmail, iCloud and generic IMAP connectors do not establish that boundary and must omit the evidence field. Keep financial alert activation disabled until a connector-specific attestation path has independent provider-equivalent evidence. Readable Mail and ordinary correspondence remain available.

Attested evidence may contain legitimate split iCloud stamps. Conflicting verdicts, duplicate DMARC `header.from` claims and malformed verdict tokens fail closed. The bounded scanner ignores quoted reasons and nested comments, honors escapes and rejects unbalanced trusted syntax; a later passing stamp cannot repair malformed evidence. Finance discovery skips unverified bank candidates, continues later pages and other accounts, and records affected coverage as unavailable. A successful scan of another account does not certify the unavailable account.

Ingest version 2 uses this contract. The domain wire decoder accepts legacy version 1 payloads while downgrading their authentication to unknown for every consumer, preserving message IDs and deduplication. Deploy all producer/drainer readers before enabling consumers: old strict readers cannot consume version 2. No configured financial consumer or production-equivalent provider verification is introduced here. Before rollback, disable financial consumers and retain queued records. Retain this release’s Finance discovery list/answer/scan provenance gates in the rollback build, or disable all three discovery entry points and its queued scan worker before serving an older build. Disabling ingest consumers alone is insufficient: older discovery code can list or answer legacy finds and can trust raw headers during queued scans. Never recover capability by trusting raw headers.

Finance find keys prefixed `attested:v2:` identify revalidated evidence. Legacy unanswered finds are hidden and cannot be answered until equivalent attested evidence replaces the source fields in place, even at the same received timestamp. Historical decisions suppress duplicate suggestions without relabeling their old evidence. Undo may clear that decision but leaves an unverified source hidden until fresh verification. The scan's `found` count remains a historical run aggregate; it does not prove current attestation or count currently actionable suggestions. No database migration or deletion is required.

Local parser, replay and PostgreSQL tests establish these application guarantees using explicitly attested fixtures. They do not establish real provider authentication provenance or opt-in alert delivery. Those remain activation gates under M8 in the [communication checklist](../issues/master-plan/04-communication.md#m8--mail-upkeep).

Authentication evidence is rejected before scanning when it exceeds 64 results or 131,072 aggregate characters, even if a passing stamp follows. Setup only advises reconnection for an explicit reconnect recovery state; generic unavailable may mean Mail access or unsupported sender verification and is reported through Sonner without diagnosing credentials. Current connectors still lack trustworthy provider metadata attestation; provisional financial alerts remain disabled pending that evidence and independent provider verification.
