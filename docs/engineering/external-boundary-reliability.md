# External Boundary Reliability

An external dependency is any system whose availability, authority, timing, or state nohmi does not
fully control. This includes provider APIs, databases, queues, object stores, mail protocols,
webhooks, model hosts, operating-system bridges, deployment services, and browser redirects.

The engineering mistake to avoid is proving only that the application code is plausible.
Production behavior crosses several independent contracts, and every one must be reasoned about
and evidenced.

## Readiness is a sequence, not a boolean

Use these terms precisely:

| State | What has been established |
| --- | --- |
| Declared | The dependency, capability, owner, and required configuration are documented. |
| Configured | A value is present in the intended runtime. This does not prove that a secret is valid. |
| Authorized | The credential, consent, scopes, role, callback, and resource policy permit the operation. |
| Reachable | DNS, routing, proxy, TLS, protocol, port, firewall, and security-group rules permit the path. |
| Bounded | Deadlines, per-attempt timeouts, payload limits, pagination, concurrency, and rate behavior fit the caller's budget. |
| Recoverable | Partial success, duplicate delivery, process loss, retry, cancellation, and repair have explicit semantics. |
| Observable | Progress, freshness, failure, correlation, and operator or user recovery are visible without exposing secrets. |
| Verified | Production-equivalent evidence has exercised the real path at the appropriate risk level. |

Do not describe an integration as “working,” “healthy,” or “fully configured” when only an
environment variable or API key is present. Secret values must never be printed merely to inspect
them; validate them through the least-privileged, non-destructive operation that proves the required
capability.

## Required boundary record

Before implementing or reviewing a changed external boundary, answer this matrix. Put stable
answers in the nearest architecture, engineering, or deployment document and change-specific
evidence in the pull request.

| Concern | Required question |
| --- | --- |
| Capability and owner | What exact operation crosses the boundary, and which component owns it? |
| Configuration and authority | Which runtime value, identity, scope, consent, role, callback, or resource policy authorizes it? |
| Transport | Which host class, protocol, port, TLS mode, proxy, ingress, and egress path does it require? |
| Time and capacity | What is the caller deadline, per-attempt timeout, retry allowance, page or payload bound, concurrency limit, and rate-limit behavior? |
| Commit point | What durable state means the request was accepted, and what work may continue afterward? |
| Delivery semantics | Can work be duplicated, reordered, partially applied, cancelled, or replayed; what makes it idempotent or reversible? |
| Degraded behavior | What does the user or caller see when the dependency is slow, denied, unavailable, or only partly successful? |
| Recovery and observation | Who retries or repairs it, where are progress and redacted errors stored, and which signal identifies a production failure? |
| Evidence | Which checks prove code behavior, runtime policy, production-equivalent reachability, and post-deploy operation? |

If an answer is unknown, record it as an evidence gap or blocker. Do not silently replace it with
an assumption from a local mock, SDK default, remembered cloud policy, or the presence of a secret.

## Required reasoning method

Review the complete path, not only the function changed in the diff:

1. Trace the request from caller and public edge through the handler, persistence, asynchronous
   work, external dependency, projection, and user/operator feedback.
2. Inventory every network hop, SDK-created socket, callback or webhook, credential boundary,
   timeout, queue or scheduler handoff, and durable write on that path.
3. Compare application assumptions with deployed configuration and infrastructure as code. A
   port in a client, callback in a dashboard, or permission in code is not automatically present in
   the runtime environment.
4. Identify the commit point. Work that can outlive the caller's deadline must cross a durable
   handoff before the response and must not depend on an in-memory promise for eventual recovery.
5. Challenge the happy path with at least: invalid authority, unreachable or hanging transport,
   rate limiting, malformed response, partial persistence, duplicate or replayed delivery, and
   process loss after the commit point.
6. State the disconfirming case explicitly: **What could make all current tests green while this
   still fails in production?** Add evidence or expose the remaining risk.

This reasoning is required even when the code change is small. External failures usually live in
the negative space between application, infrastructure, provider configuration, and operations.

## Time and lifecycle rules

- Each downstream timeout must leave budget for the caller to persist state and return a controlled
  result before its own deadline.
- Retries consume the same end-to-end budget; multiplying a per-attempt timeout by retries must not
  exceed it.
- Paginated, bulk, backfill, discovery, and reconciliation work is background work unless it has a
  proven small bound.
- Acceptance and completion are distinct states. Return success only for the state durably achieved
  so far, and name pending work honestly.
- Background work needs a durable identity, idempotency or reconciliation rule, progress state,
  bounded retry, stale-work recovery, and a terminal error or repair path.
- Increasing an edge timeout is a capacity decision, not a substitute for a missing lifecycle
  boundary.

## Evidence ladder

Use evidence proportional to the failure cost. No single layer proves the whole boundary.

1. **Static contract:** schema/config validation, lint rules, and consistency checks catch declared
   drift.
2. **Behavior tests:** unit tests cover parsing, timeout, cancellation, idempotency, and degraded
   states.
3. **Integration tests:** the real persistence and lifecycle path covers partial success, retry,
   replay, and process-boundary behavior using a simulator or controlled dependency.
4. **Runtime-policy evidence:** infrastructure validation or plan proves required secrets,
   routes, protocols, ports, roles, callbacks, and resource policies are wired.
5. **Production-equivalent smoke:** a least-privileged non-destructive operation proves authority
   and reachability from the deployed runtime.
6. **Post-deploy evidence:** health, structured logs, metrics, alerts, and a repair action prove the
   boundary remains operable.

A mocked success response proves application behavior only. A successful infrastructure plan proves
declared policy only. A healthy process proves neither that credentials work nor that the required
external capability is reachable.

## Change and review gate

A change to an external dependency is incomplete until:

- code, runtime configuration, infrastructure, deployment order, and current docs agree;
- the boundary record has no hidden unknowns;
- failure and recovery behavior is tested at the layer that owns it;
- the pull request separates what is implemented from what is actually evidenced;
- any production-only verification is listed with its owner and safe post-deploy action; and
- rollback does not strand accepted work or destroy the evidence needed to reconcile it.

Specialized standards may add stricter rules. Connector work additionally follows
[`connector-reliability.md`](connector-reliability.md), and database changes follow
[`database-migrations.md`](database-migrations.md).

## Finance provider authorization handoff

The Finance account-connection boundary creates a Plaid Link authorization handoff; the API owns
the attempt record and the Plaid connector owns the provider request. The configured Plaid client
identity, allowed products, country, redirect/callback settings, and the user's consent authorize
the operation. Connector transport must use the shared HTTPS timeout policy and the request must
fit within the API deadline without retrying an unbounded provider workflow.

The durable commit point is a `finance_account_connections` row in `pending` state, created before
the provider request. A successful provider response stores the short-lived handoff artifact and
its expiry before returning it. Provider rejection or transport failure changes the attempt to
`failed` with a redacted error requiring a new attempt. Replay of the same key never repeats
the provider request. Completed exchange changes it to `connected`; expired
artifacts remain observable as pending-but-expired and require a new connection attempt. Process
loss after the pending commit is therefore visible and recoverable rather than indistinguishable
from a request that never started.

Only execution-authorized start/completion responses may expose the short-lived authorization
artifact, provider and expiry. Ordinary connection-status reads redact the bearer artifact. It must never contain Plaid access tokens, refresh tokens, encrypted credentials, or
raw provider errors. Idempotency is scoped to the user and requested attempt; a failed attempt is
retried with a new key, while replay of a completed key returns the original result.

Behavior coverage must prove pending persistence, success metadata, expiry, redacted failure, and
idempotent replay. Production-equivalent evidence must separately prove runtime authority,
outbound HTTPS reachability, Link configuration, callback correctness, and successful transition
from a handoff to connected accounts. Green mock tests do not prove any of those runtime facts.

### Direct bank sign-in on web and iPhone

Hosted consent above and direct Link have separate entry points. For a new direct connection the
API returns the Link token with an opaque intent ID bound to the current owner and login session
for 30 minutes. Update mode instead uses the existing account's reconnect route. Both apps drop
callbacks when the initiating session changes. Old clients missing the intent must update and
restart. Deploy the additive migration before the API and coordinate both app updates.

Before enabling new direct connections, confirm that Plaid has enabled full non-hosted Link session
results for the client in that environment. Complete a controlled web and iPhone sign-in and verify
that `/link/token/get` on the exact issued Link returns the one callback public token in
`link_sessions[].results.item_add_results[]`. Hosted Link success alone does not establish this.
Inspect only redacted outcomes. Repeated empty results require checking this entitlement and
delivery latency with Plaid. A denied or unavailable capability blocks new direct connections.

The API encrypts the original Link token with its intent, owner and session, indexing a unique
hash. The exchange endpoint rechecks live session ownership and Finance execution access before
looking up that Link at Plaid. Missing, ambiguous, or mismatched results never claim or exchange a
public token. A delayed lookup leaves the intent available for an identical callback until expiry.
The app directs the person to check Accounts and try again later. A verified response must still
pass a second locked session and expiry check. The one-use claim erases the encrypted Link and
stores a SHA-256 digest of the public token with a unique index across attempts before exchange. A
competing callback during processing is told to check Accounts. A different token, expired link, or
uncertain exchange after two minutes requires fresh consent. The API never automatically resends a
consumed token. A late worker cannot overwrite an abandoned claim. The existing Plaid HTTPS/443
transport has a 15-second deadline per request. The interactive path does not wait for transaction
synchronization.

After consent, at most three local persistence attempts store the encrypted credential receipt and
mark its intent retained in one transaction. The receipt ID is the intent ID. Identical deliveries
resume from this receipt without looking up Link again. Accounts can finish a retained connection
after a browser restart or transient account-read error. A reconnect-only provider failure clears
the credential and requires a new sign-in. A terminal duplicate directs the person to existing
accounts even after a lost response. An interrupted exchange before retention can leave a provider
grant without a local credential. Check Accounts and restart consent if necessary. A storage outage
after exchange emits the redacted `exchange_persistence_failed` event. The Finance sweep prunes up
to 100 expired intent records at a time, retaining claimed fingerprints for 24 hours. Never log
Link, public or access tokens. Local concurrent and failure tests use a simulated provider. Real
Link consent, native return handling, provider configuration and runtime connectivity require
separate evidence.

### iPhone Plaid Link

The iPhone app presents Plaid's native Link (`react-native-plaid-link-sdk`, which vendors
`LinkKit.xcframework`) for a link token issued by the existing human-session routes
`POST /v1/finances/plaid/link-token`, `/v1/finances/plaid/exchange` and
`/v1/finances/accounts/:id/reconnect`. The app holds no Plaid client identity or secret. Bank
credentials go from Plaid's screens to Plaid over its own HTTPS/443 transport; nohmi receives only
the public token, institution and account names and masks. Link runs for as long as the person
needs, so it is outside the API's 15-second request bound; each API call on either side of it is
an ordinary bounded request.

The commit point of a new connection is the exchange response. The public token is single-use and
the exchange route takes no idempotency key, so the app never repeats an exchange whose outcome is
unknown; an Item created by a lost response appears when accounts are next read. Reconnect
completion is idempotent by key and may be retried. Cancel, a Plaid error and a module that cannot
load each end in a stated "nothing connected" or "nothing changed" result.

Plaid requires a `redirect_uri` on the link token for institutions that sign in through OAuth on
iOS, in update mode too. The iPhone app names itself (`client: "ios"`) when it asks for a token,
and the API adds the optional `PLAID_IOS_REDIRECT_URI` to that token only. The setting must be an
HTTPS URL without credentials, query or fragment; startup fails otherwise. Unset, or for any other
caller, the request to Plaid is byte-for-byte what it was, so web is unaffected. One exception: for
an account the bank stopped sharing, every caller's update-mode token also sets
`update.account_selection_enabled`, so the person can choose the account again. Only mocked requests
cover it; no live bank has restored an account this way yet. The intended value
is `https://<production web origin>/plaid/return`, the path COO-233 reserves. The Mac mini stack
forwards the variable.

The setting is Declared only. Three things outside this boundary record must be true before it is
set in production, or Plaid will reject the token or return to a page instead of the app: the same
URI is in the Plaid dashboard's allowed redirect URIs; that origin serves an
`apple-app-site-association` file covering `/plaid/return` for `app.personal-os.mobile`; and the
app is built with the matching Associated Domains entitlement (the last two belong to COO-233).
The app drops the returning link without reading or logging it (COO-233); whether Link then
resumes by itself has not been checked on a device. Nothing serves `/plaid/return` on the web, so
if iOS does not hand the link to the app the person lands on the web shell; that is a known gap.
Until all of this is in place OAuth institutions are not expected to complete on iPhone. That is a
declared gap, not a verified failure mode.

Component tests replace the native module and prove the app's handling of success, cancel, provider
error, refusal and unknown outcomes. They do not prove that the pod links, that Link presents, that
a token issued by the deployed API is accepted by the SDK, or that any institution completes. Those
need a native build, a sandbox institution in the simulator and a real institution on a phone.

## Ritual optional-step follow-ups

The ritual API owns acceptance of optional follow-ups. A human-session completion action authorizes
up to 20 owner-scoped native Reminder rows in the same PostgreSQL transaction as ritual completion
and its idempotency receipt. No new provider, port, credential, or recurring scheduler is introduced.
The desktop coordinator fetches these reminders over the existing authenticated HTTPS API and uses
the existing OS reminder scheduling path, preferences, quiet hours, and permission checks.

The database commit is the acceptance point. Failure before commit rolls back completion and every
reminder; replay returns the stored outcome without creating duplicates. The encrypted desktop
queue holds offline intent, labels it pending sync, and uses existing conflict/export/discard
recovery when a ritual expires or changes before synchronization. An accepted late reminder is
moved to at least one minute after API acceptance so it remains eligible for scheduling. Requests
are bounded to a time within 26 hours of the observed completion (including a DST fall-back day).
Redacted reminder audit events link the occurrence without copying answers or step labels.

Unit, database integration, and native tests establish acceptance and replay behavior. OS delivery
can still fail with green tests if notifications are disabled, the Mac is asleep, the coordinator
cannot refresh, or the OS refuses presentation. A rebuilt desktop app and an authorized real-device
notification smoke are required before claiming production notification delivery for this change.


## Browser ritual presentation

The authenticated ritual API remains the authority for browser and desktop occurrences, revisions,
responses, and actions. The browser uses its existing session transport and the configured app/API
origin; it introduces no provider, port, permission, or screen-capture dependency. Read the current
state every ten seconds while visible and on focus/reconnection. Browser timers may be throttled
or suspended, so anchor snooze/expiry to server time plus monotonic elapsed time and refresh on
return. A closed tab cannot deliver a ritual.

A successful mutation response is the commit evidence; browser writes do not cross the native
queue and cannot claim offline acceptance. Cancel old reads before accepting mutation state and
scope caches to the authenticated owner. Existing denial handling clears private ritual state on read 401/403 and expired-session mutations;
late writes cannot populate a replacement account's cache. Read failures retain the last known
window only until expiry, expose Sonner retry feedback without repeated polling toasts, and never
claim completion. Mutation failures preserve the shared checklist's correction/retry behavior.
Shared revisions resolve races with other tabs and desktop; refresh settles the other view.
Actual browser background scheduling and native macOS window delivery still require runtime checks.


## Finance institution branding

The Plaid connector owns read-only `/institutions/get_by_id` with optional metadata. Existing
Plaid client/secret, environment and US institution coverage authorize it; existing HTTPS/443
provider egress applies. The response is bounded to 96 KB and a request uses the shared 15-second
transport deadline without inline retries. Only bounded PNG data, strict six-digit hex colors and
HTTPS website metadata enter the domain. No browser logo-service request or new external service
is introduced. Official account names already feed display names; the provider-reported account
mask is preserved through the shared bounded (32-character) identity contract. This work does
not request full account/card numbers.

The existing owner-scoped Provider Item sync lease owns branding acceptance. Its PostgreSQL row
stores institution identity, safe metadata, next refresh and a fixed redacted failure code. One
lookup serves the Item's linked accounts. Cache successes, including unavailable artwork, for
seven days; retry failures after one hour during the next eligible ordinary sync. A crash before
commit leaves the existing due work recoverable; a lost/replaced sync or maintenance claim cannot
commit metadata. Account/transaction synchronization proceeds after optional branding failures.
Preserve last-good metadata only for the same institution; a verified identity change clears old
branding. No callback waits for branding, separate scheduler or migration-time provider backfill
is introduced. Existing connected Items fill the cache through normal sync without reconnecting.

Public account serializers expose branding through the existing owner-checked Item relation and
`accountMask` through the shared `provider_account_mask` account field. Bitmap artwork is omitted
by default from service and agent/context projections; authenticated human account/status/setup
routes explicitly request it for display. Other institution metadata remains available without
copying decorative base64 into agent prompts. List, status and connection completion use the same cached
source; metadata is not an independent ledger. The additive nullable migration preserves existing
accounts and requires no synchronous data rewrite. A failed logo decode uses the shared mark or
monogram. Branding failure does not change financial freshness or claim that sync failed.

Connector and database tests prove sanitization, cache timing, failure isolation, owner separation,
and fencing. They do not prove production credential authority or deployed reachability. After
release, the deployment owner must observe one ordinary Item sync, confirm safe cached metadata
and logo display, and inspect `branding_failure_code` / `branding_next_refresh_at` on failures.
Green local tests can still coexist with missing bank artwork, Plaid configuration rejection,
provider downtime or browser image-decoder failures. These retain honest fallbacks.

## Plaid transaction webhooks and sync on open

Two signals make a Plaid Item due sooner than the six-hour poll. Neither calls a Plaid data API nor
writes a transaction: each only moves the Item's `next_sync_at` and records `sync_requested_at`,
and the existing once-a-minute scheduler runs the ordinary claimed `/transactions/sync`. The paid
`/transactions/refresh` is never used. The poll stays as the safety net.

**Webhook.** `POST /v1/webhooks/plaid` is public and exists only when `PLAID_WEBHOOK_URL` is set to
exactly that route on `API_BASE_URL` (startup fails otherwise). Plaid reaches it over HTTPS/443
through Cloudflare Tunnel and the gateway, which already routes every API path. The API reads at
most 64 KiB, then verifies the `Plaid-Verification` JWT: the algorithm is pinned to ES256 before
any key lookup, the issue time must be within five minutes, the SHA-256 of the exact body must
match, and the signature must verify with the key Plaid serves from
`/webhook_verification_key/get` (shared 15-second transport, 16 KiB response). A rotated key
verifies only what it signed before `expired_at`. Keys are cached in memory for a day. Concurrent
deliveries for the same key share one lookup, including during an outage. A failed lookup leaves
no cached failure. Each delivery still requires its own signature and body checks. The limit of ten
uncached lookups per minute applies across key IDs. Unverifiable deliveries
get 401 and change nothing. A key lookup that fails, or a database write that fails, gets 503 so
Plaid redelivers. A verified delivery whose `environment` differs from `PLAID_ENV`, whose type is
not a transaction sync code, or whose Item is unknown gets 200 and changes nothing.

For a verified `TRANSACTIONS` webhook (`SYNC_UPDATES_AVAILABLE`, and the legacy update and removal
codes), one transaction locks matching Items in ID order and commits the scheduling changes. A healthy idle Item becomes
due now. An Item in backoff or needing repair keeps its schedule; its request is only recorded. Each claim
consumes earlier request markers. A webhook that wins the Item lock before settlement sets a
new marker and keeps a healthy Item due, including after lease expiry. A webhook that waits for
settlement sees the resulting schedule and advances the next poll if healthy. Duplicate and reordered deliveries are idempotent because the sync is
cursor-based. Process loss after the commit leaves a due Item; before it, Plaid redelivers.

**Registration.** New Link tokens (web, iPhone and hosted Link) carry the webhook. Plaid does not
change an existing Item's webhook through update-mode Link, so the ordinary claimed sync converges
each Item with `/item/webhook/update` when its stored `webhook_url` differs, then stores the URL
Plaid confirmed. A failure is logged as `plaid_webhook_registration_failed` with a fixed code, never
fails the sync, and is retried on the next sync. Existing Items therefore register within one poll
interval of deployment, or sooner on an app open, without reconnecting.

**Sync on open.** Opening Finances on web or iPhone, or returning to it, calls
`POST /v1/finances/sync-requests` (human session, at most once a minute per owner). Healthy idle
Items whose last success is older than 15 minutes become due; fresh, already due, in-flight and
recovering Items are reported and left alone. The client refreshes Finance reads once, 90 seconds
later, if a sync is pending. The owner retains this deadline across quick remounts. Success and failure are silent, like an autosave.

Tests prove signature, freshness, body binding, algorithm pinning, key expiry and lookup bounds
with generated P-256 keys, and on PostgreSQL the durable request, in-flight race, backoff and
repair protection, owner scoping, deduplication and registration convergence. They cannot prove
that Plaid's production keys verify, that Plaid can reach the public route through Cloudflare (a bot
rule or challenge would silently block it), that Plaid sends webhooks for every institution, or how
quickly Plaid has new data. Production evidence after deploy: set `PLAID_WEBHOOK_URL`, observe
`plaid_webhook_registration_failed` absent and `webhook_url` filled on each Item after its next sync,
fire a sandbox webhook (`/sandbox/item/fire_webhook`) against a sandbox deployment or watch for
`plaid_webhook_received` with `source: "sync_requested"` in production, and confirm a sync follows
within about a minute. Rollback is unsetting the variable: the route disappears, Plaid's deliveries
fail and stop mattering, and polling and app opens continue.

## Expo human session boundary

The native client consumes the existing API's expiring, revocable human sessions using
its shared typed client. The user submits credentials to the configured HTTPS API origin
(defaulting to the desktop hosted API); native requests omit cookies and send the session
in the Authorization header. Redirects are rejected and requests are bounded to 15 seconds.
SecureStore contains only the session token in an origin-scoped v1 key; passwords and user
records are never persisted. Login acceptance is the server-issued session plus successful
secure storage. If storage fails, the client attempts revocation and does not unlock UI;
a failed compensation can leave a server session until its existing expiry, without a local
credential. Startup and foreground `/v1/me` validate authority. A 401 purges local identity;
network failures retain the token for retry and never imply successful restore. Logout waits
for confirmed server revocation (or an already-invalid session) before clearing local state.
Keychain deletion failure after revocation cannot restore access because `/v1/me` rejects it.
There is no new refresh token, permission grant, offline write queue or cached domain data.

Unit tests cover session restore, expiry, transport failure, revocation, persistence failure,
and concurrent session actions. Hosted unauthenticated `/v1/me` returned 401; iOS/web exports
and simulator sign-in rendering are separate evidence. These do not prove a successful
physical-device sign-in, Keychain restore, or haptic quality. Web preview authentication also
requires its origin to be allowed by existing CORS policy; native requests have no browser CORS.

## General Texting routine handoff

The Texting coordinator reuses the owner's registered Claude routine and encrypted fire credential,
but requires separate human opt-in, active verified SMS consent and a live original connection with
Texting read/write/execute and standing execution policy. The credential authorizes only a wake-up;
workspace API permissions still govern every effect. The connector posts only a local run ID to
`api.anthropic.com` over HTTPS/443, without redirects, within 15 seconds and a 16 KiB response cap.
No API-key model call or paid fallback exists. Account billing configuration must be checked in Claude.

The message/queue commit acknowledges inbound acceptance. A separate submitting commit freezes the
batch before transport; an uncertain provider response remains fenced against automatic replay.
A successful response proves session creation only. The agent must claim through nohmi and record
checkpoints and a reply; the reply row and run completion commit before one SMS submission.
Provider timeout retains that message with unconfirmed delivery. Recovery reads and idempotent
same-body replies do not resend it. Consent epochs, live grants and schedule identity are rechecked
under locks; pre-handoff quiescence releases work, while crash after the submitting commit requires
inspection. Human closure requires confirming the Claude session stopped and never replays work.

PostgreSQL tests cover durable batching, competing claims, revoked consent/grants, tenant isolation,
explicit Finance routing, uncertain host/send behavior and recovery. Browser tests use synthetic
history and prove rendering only. Green tests can coexist with absent routine entitlement, missing
MCP permission, stale host instructions, provider rate limits or carrier rejection. The deployment
owner must verify those live boundaries before describing the feature as operational.

### Texting fallback notices, workspace metadata and reply proof

Fallbacks reuse the configured Twilio connector and consent/quotas of `sendNotification`; no new
host, port, model API or credential is introduced. A bounded rotating scan considers 25 failed or
stalled runs per pass. Under the existing owner/connection serialization, it rechecks current run,
phone epoch and routine identity, reserves one system message and its run notice ID, and commits
before provider submission. Each owner has a fifteen-minute notice cooldown. A lost result retains
the reserved message; it never triggers an automatic second send. Revocation, quota or provider
unavailability can still prevent the notice. Redacted background errors retain recovery observation.

The setup gate requires a delivered, provider-submitted, authenticated agent message linked to a
real incoming batch and current configuration. Human-visible metadata is not proof of a workspace
effect. Tags and reply references are owner-bound conversation metadata; workspace filtering occurs
before pagination and does not produce a full-context send receipt. Loopback-only development
previews contain fictional records, make no provider call and cannot update verification state.
PostgreSQL tests establish concurrency, cooldown, isolation and proof transitions; local browser
checks establish layout and gating only. Real routine and carrier acceptance remain rollout evidence.

## iOS Finance push delivery

The API owns direct APNs notification delivery; the native app opts in explicitly and obtains an
APNs device token with Expo's `getDevicePushTokenAsync`. This path uses neither Expo's relay nor
SMS consent. `NATIVE_PUSH_ENABLED` defaults off. Deployment supplies `APNS_TEAM_ID`, `APNS_KEY_ID`,
`APNS_PRIVATE_KEY_BASE64` (an encoded P-256 PEM), `APNS_TOPIC` and `APNS_ENVIRONMENT`; production
allows only production APNs and the `app.personal-os.mobile` topic. The Mac Mini Compose allowlist
forwards these values. The deployment owner provisions secrets separately; never commit them.

**Outbound ceilings and kill switch.** Every push and every SMS passes a hard per-person ceiling
just before the provider call, whatever produced it (Finance discovery, Mail, agent replies,
notices). Native push allows `NATIVE_PUSH_HOURLY_LIMIT` (4) per hour and `NATIVE_PUSH_DAILY_LIMIT`
(12) per rolling day across all devices, excluding the once-a-day morning briefing, counted from the
per-person `native_push_charges` ledger so logout or re-enrollment never resets it; a delivery
over the ceiling ends `suppressed` with `push_budget_exhausted` and is never sent later, so a
backlog held by quiet hours cannot arrive as a burst. SMS, agent texts and nohmi notices together,
allows `SMS_LIMITS` in `apps/api/src/texting/service.ts`: 5 per minute, 6 per hour, 15 per rolling
day and 40 segments per day. Setting `NATIVE_PUSH_ENABLED=false` or `TEXTING_ENABLED=false` and
restarting the API stops each channel outright; disconnecting Texting in Settings or through the
`disconnect_texting` MCP tool stops SMS for one person without a deploy. Read the Dec 18 incident
in `docs/issues/notification-flood-guardrails.md` before raising a ceiling.

**One app per alert.** The workspaces that are iPhone apps of their own register separately, with the
`app.personal-os.<workspace>` topic and the identity of nohmi on the same iPhone. An alert goes to that
workspace's app when it is registered there, and to nohmi otherwise. An app registers whenever iOS allows
its alerts, even with its own switch off, so off never means "send it from nohmi". nohmi reports which apps
are installed each time it opens; a deleted app, a withdrawn permission or a device Apple refuses hands the
alert back to nohmi. Due tasks (`task_due`) go to noTasks, and to nohmi only when Apple refuses
that one. They are exempt from quiet hours, because the person chose the time, and from the shared
ceilings, with one of their own of 30 per rolling day.

**A connection that broke** (`connection_problem`) is the one alert outside those shared ceilings, because
a busy day must not hide that mail or transactions stopped. It has its own: `CONNECTION_ALERT_DAILY_LIMIT`
(4) per rolling day, 15 minutes apart, and one alert covers everything broken at that moment. Each
connection alerts once until everything that was broken has worked again, and a second time only when
trouble nohmi was waiting out turns into a sign-in only the person can renew. It goes to a phone that
allows Finance or Mail alerts, waits for quiet hours to end, and is dropped if the connection works by
then. It is sent as time-sensitive, which needs the entitlement in `app.config.ts`; without it iOS shows
an ordinary alert. Apple keeps it for a day, not an hour, for a phone that is off. Its words name the
kind of thing that stopped and the provider, never an address or a bank. X and cloud storage don't alert.

HTTP/2 over TLS/443 to `api.push.apple.com` (or explicitly selected development sandbox) is bounded
to ten seconds, one request at a time and 25 delivery claims per pass. ES256 provider JWTs are cached
for 30 minutes. Notification payloads contain only generic text, the workspace's
name and opaque event/audience IDs, never financial records, transcripts, tokens or provider error
bodies. A new-mail alert may also carry who wrote, encrypted with a key that iPhone made
(`apps/api/src/notifications/alert-sender.ts`), so Apple relays it without reading it. The key sits
in the iPhone's Keychain, readable after the first unlock because most alerts arrive on a locked
phone, and is deleted at sign-out; the server stores it with the encrypted device token. An alert
that speaks for several emails names nobody.
The routing fields are repeated under `body`, the only key of a direct APNs payload that
`expo-notifications` passes to the app on a tap. The iPhone extension in
`apps/mobile/targets/notifications` adds the picture: the workspace's icon, or the sender's company
icon (from DuckDuckGo's icon cache, by domain, as Mail does) or initial. If it fails or runs out of
time, iOS shows the alert as the server sent it. These are iOS communication notifications, which
by default skip the scheduled notification summary; the ceilings above are unchanged. APNs may retain a generic alert for up to one hour for an offline phone; expiry prevents
indefinite delayed presentation. A tap on a delivered alert must pass current authorization. APNs acceptance proves provider acceptance, not phone presentation.

The reply transaction commits a deduplicated native event and device-specific delivery outbox.
Bounded rotating canonical discovery repairs actionable-work publication without holding financial
execution. Enrollment never backfills historical events. Stable source revisions prevent repeated
unchanged blockers. Events expire for delivery after 24 hours; current source state, owner, actual
unexpired session, installation audience/revision, token environment, opt-in, preferences and quiet
hours are checked before submission. Session/device locks serialize submission with logout and token
rebinding. Notification taps resolve through the authenticated API using the installation ID; stale
or switched audiences cannot reveal a destination.

A committed `submitting` delivery precedes transport. A timeout, process loss, malformed/oversized
response or network error leaves `uncertain`, with no automatic replay. Explicit APNs 429/500/503
rejections allow at most three total attempts; invalid device responses disable the registration.
Quiet hours defer without consuming provider attempts. Lease recovery converts interrupted submits
to uncertain. Redacted outcome codes and persisted state support operator inspection. A refusal also logs
`native_push_refused` with Apple's own reason, the status and the app's bundle ID. An APNs key can be
limited to chosen bundle IDs, so nohmi's alerts working says nothing about noMail's. Revoking a
session cascades its device registrations and pending deliveries. Disabling the feature stops
provider submission while preserving event evidence.

Official contracts: [Expo direct APNs delivery](https://docs.expo.dev/push-notifications/sending-notifications-custom/),
[Apple request protocol](https://developer.apple.com/documentation/usernotifications/sending-notification-requests-to-apns),
and [Apple response handling](https://developer.apple.com/documentation/usernotifications/handling-notification-responses-from-apns).
Behavior tests prove application and persistence semantics only. The deployment owner must separately
verify APNs key authority, host HTTP/2 reachability, signed entitlement/environment, and a TestFlight
phone's token registration and visible notification. Missing permission, Focus, device offline state,
revoked credentials or wrong entitlements can still prevent presentation despite green tests.

Numbers on the app icons and alerts about decisions and events use the same path. Their choices, limits
and what can still fail are in [workspace alerts](workspace-alerts.md).

## Today morning briefing push

The daily morning briefing reuses the iOS push path above: the same APNs transport, device
registrations, outbox states, lease recovery and `NATIVE_PUSH_ENABLED` switch. It adds no provider,
port, credential or agent schedule. The API's existing 30-second native-push pass notices when an
account's morning time (`today_dashboard_settings.morning_minute`, default 7:30; independent of
the `morning_hour` that times the dashboard and Mail digest) has arrived in its
planning time zone and commits one `native_push_events` row of source type `today_briefing` whose
revision is the local date. Discovery excludes existing dates and unknown PostgreSQL zones.
Near clock changes it admits additional candidates for the shared scheduling rule. A skipped time
starts at the first valid minute after the gap on that date. If the gap lasts until midnight,
there is no briefing for that date and pending retries are suppressed. A repeated time starts
at the earlier occurrence.
Both discovery and submission require the same local date and fewer than three elapsed hours
since that instant. The unique event key prevents another event on retries or restarts.
Finance and Mail deliveries get their own page of up to 25 before up to 25 briefing deliveries.
After 20 seconds in the briefing page, no new event read starts in that pass. In-flight work may
finish later and unclaimed rows stay pending. A failed discovery pass
is logged as `native_push_morning_discovery_failed` and never blocks Finance discovery or
dispatch; one account's failure is logged and passed over, then retried on a later pass.

The briefing goes to every live device registered for Finance or Mail notifications; there is no
separate device opt-in. The body is computed from the Today glance at submission, never stored:
the verdict line plus at most three counts ("Tasks 2 · Mail 1"), with no titles, senders, amounts
or event names, because the lock screen shows it. A stale glance says "Last checked 6:10"; a glance
that cannot be read says nohmi couldn't check the day. An account with no workspace set up is
suppressed (`not_set_up`): set up means Mail, a provider calendar or a Finances account is
connected, or Tasks/Reminders holds at least one record. The glance verdict cannot be that signal,
because Tasks is always readable. A set-up check that fails or times out sends nothing: the
delivery retries as `pending` (`setup_unknown`) for at most three attempts, then is suppressed;
"couldn't check" is only for a set-up account whose glance failed. Both reads share a 20-second
deadline inside the 60-second submission lease, and the result is read once per event per pass.
The glance is read before the transaction that locks the session, device and then delivery rows;
every eligibility check runs again inside it, and nothing is sent unless the delivery is still
`submitting` with an unexpired lease (`lease_expired` retries otherwise). Reads already in flight
at the deadline keep their pool connections until they finish. A source the background read
could not reach is logged as `today_briefing_source_failed`, separate from a person's
`today_glance_source_failed`. Switching the briefing off, or account notifications off, suppresses a
queued delivery. Whether the quiet window (22:00 to 8:00 by default) holds the briefing is
the single `MORNING_BRIEFING_QUIET_HOURS` rule in `native-push-service.ts`: `exempt` (current) sends
at the chosen time like an alarm; `wait` holds it until quiet hours end, within the three-hour
cutoff. Yesterday's queued briefing is suppressed once the local date changes. Delivery states are the existing `pending`, `submitting`, `accepted` (APNs accepted, not
shown), `uncertain` (no replay), `failed` and `suppressed`, with redacted outcome codes.

Database integration tests prove scheduling, idempotency, DST, suppression and honest failure
recording with a stubbed transport. They do not prove APNs authority or reachability, that iOS
presents the banner (permission, Focus, a sleeping or offline phone, the one-hour APNs expiry) or
that a TestFlight build routes the tap to Today. Those need the deployment owner's APNs evidence
and a device smoke at the briefing time.

## Finance setup Mail look

Finance setup's look through Mail for missed accounts is background work: the setup request commits
a queued `finance_mail_scan_runs` row and returns, and leased scheduler passes read Gmail and
iCloud a bounded page at a time, committing a resume cursor with each page. The boundary record,
limits and what could still fail in production (Gmail quota shared with the Mail sync, token
refresh and revocation, iCloud IMAP throttling, lease expiry on a slow page, senders outside the
known domains) are in
[connector reliability](connector-reliability.md#finance-setup-look-through-mail). Only mocked
providers and local PostgreSQL have exercised it.

## Computers and their reporter

A script on each of the person's computers calls nohmi; nohmi never connects to a computer. Code:
`apps/api/reporter/`, `apps/api/src/computers/service.ts` and `apps/api/src/routes/computers.ts`.

| Concern | Answer |
| --- | --- |
| Capability and owner | The reporter sends a reading and gets back orders: wake another computer, restart nohmi, restart, or clear a list. At most ten come at once, and a restart comes last. The API decides what is ordered. The computer decides what it will do. |
| Configuration and authority | A setup line holds a code that works once within 30 minutes. It is exchanged for a token stored as a hash, which can only report for that computer. `settings.json` on the computer lists what it may be asked to do. Setup starts it with waking others on a Mac mini, a restart on Windows and nothing on a laptop. nohmi can't change that file. |
| Transport | Outbound HTTPS to the API only. No port is opened. A wake-up is a UDP broadcast on the local network, sent by another computer that is on. |
| Time and capacity | One report every 30 seconds from a Mac and every minute from a PC, at most 128 KB, rate limited. Orders nobody picks up expire after 3 minutes; a wake gets 3 minutes, restarting nohmi 10, restarting or clearing 15. |
| Commit point | A `computer_actions` row. An app's restart or clear stays `asked` until the person says yes, for up to a day. |
| Delivery semantics | One open action of each kind for each computer. An order is handed out once. A wake is done only when the woken computer reports; a restart, only when its uptime starts over. |
| Clearing | nohmi sends only the digest of a list the computer saved itself. The computer reads its own settings again at that moment and clears only what today's rules would still clear and what is exactly as it was on the list, looking at each file once more right before it goes. It refuses folders in its `never` list, also when a link leads there, and clears nothing at all if an entry there isn't a plain whole path or can't be opened to see where it leads. When the list changes, an app's open request for the old one is withdrawn. At most 200 files are offered at a time, and all their names, sizes and dates are sent, so the person can read every one first. |
| Degraded behavior | After five quiet minutes a computer is shown as off and its numbers carry their date. Only the person's own computers and apps they allowed can see them; others get "not found". |
| Recovery and observation | On a Mac the reporter starts again at sign-in; on a PC, with Windows. The last thing that went wrong is in `last-error.txt` in its folder. Running a new setup line on the same computer replaces its token. |
| nohmi's own computer | It can't report itself down. `.github/workflows/outside-check.yml` asks the public API every 15 minutes, tries for about five, and keeps one issue open while it doesn't answer. GitHub may run a schedule late, and stops schedules in a repository with no activity for 60 days. |

What could still fail in production: storage numbers macOS counts differently, a router that drops
broadcasts, a computer whose firmware ignores wake-ups, and a Mac that needs its password after a
restart (the reporter offers a restart only with FileVault off and automatic sign-in on). On a Mac without
passwordless sudo, macOS may keep the reporter off the home network; a wake-up then says so.

## Finance host instruction delivery

The API owns current Finance workflow instructions; external hosts retain their existing cadence and
connection grants. A stable setup bootstrap loads instructions through authenticated HTTPS each
invocation and stops on load or acknowledgment failure. There is no outbound provider request, new
port or background execution in this path. Ordinary API ingress bounds apply; receipt text is capped
at 20,000 characters and history pages at 100 rows.

The commit point is an immutable served receipt containing exact code-controlled text, independent
instruction version, schedule version, original connection and credential. Owner execution guards
serialize delivery and acknowledgment with authority changes. Load operation UUIDs make exact
retries return the original receipt. Explicit host acknowledgment is separate, and requires the
same credential, current instruction version, unchanged schedule version and live authority. It is
a report of adoption, not evidence that the host followed instructions. Revocation that commits
first prevents delivery or acknowledgment; a changed schedule/version requires a fresh load.

Latest served and acknowledged receipts are distinct from issued bootstrap prompts and Chat
verification. The owner can inspect current delivery summaries, and the original host can page exact
receipt history. Actual unattended permission, external bootstrap adoption, next scheduled
invocation and successful causal Chat reply remain post-deploy evidence requirements. API tests and
an issued prompt alone cannot establish them.

## iPhone Universal Links

iOS decides whether a nohmi web link opens the app. The app owns the claim (the
`applinks:<web host>` associated-domains entitlement, written by `apps/mobile/app.config.ts` from
the HTTPS `EXPO_PUBLIC_APP_URL` of the build; archives bind it to production) and the web origin
owns the proof (`/.well-known/apple-app-site-association`, built from `apps/web/public` and served
by `deploy/nginx.conf` as `application/json`, without a redirect). The file names the App ID
`7J7HDVDCKQ.app.personal-os.mobile` and the record links listed in
`docs/design/mobile-frontend.md`, plus `/plaid/return`, reserved as the bank sign-in return link
for COO-234; the app drops that link's parameters and opens nothing. The Apple App ID needs the Associated Domains capability and a
provisioning profile that carries it; archive builds use automatic signing with provisioning
updates, which is expected to add it but is not proven until an archive succeeds.

Apple's servers fetch the file over public HTTPS/443 through Cloudflare and the gateway, not the
phone, and cache it; a device reads Apple's copy at install or update and periodically after. A
changed file can therefore take a day or more to reach phones, and a bot rule or challenge at the
edge that blocks Apple's fetcher disables the feature without any error in nohmi. There is no
request, credential, timeout or retry in nohmi's own runtime on this path, and nothing durable is
written: a link carries only a record id, and every read it triggers passes the normal session
and owner checks. The link is not an authority; a signed-out or different account sees sign-in or
"no longer available".

Degraded behaviour is the browser: when the file is missing, stale, blocked, or the entitlement
is absent, the link opens the web app as before. Rollback is removing the file or the
entitlement; removing the file takes effect only after Apple's cache expires.

Tests prove link parsing and rejection, that the file and the parser agree, that the file names
this app, and that the production nginx image serves it as JSON with 200 and a missing file as
404. A local web build was checked by hand to contain the file. None of this can prove that Apple fetched and accepted the
file, that the signed build carries the entitlement, or that iOS opens the app. After the web
deploy and a signed build, the deployment owner must check
`https://<web host>/.well-known/apple-app-site-association` from outside the network (200,
`application/json`, no redirect), Apple's copy at
`https://app-site-association.cdn-apple.com/a/v1/<web host>`, and on a phone that a record link
tapped in Notes or Messages opens the right screen without a prompt.
