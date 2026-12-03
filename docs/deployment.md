# Deployment

## Current production: nohmi on the Mac Mini

The attended Mac Mini production migration is documented in
[`deploy/mac-mini/README.md`](../deploy/mac-mini/README.md). It preserves the
database and provider/encryption configuration while deploying current code.
The attended cutover was executed on September 9, 2026. The Mac became the
authoritative writer at 14:56:22 UTC, running application revision
`fba5bc5c39f291f792bdda85fcb3d519a06c05b0`. Frozen-source counts matched all 89
relations (88 application tables plus the migration ledger); all 27 encrypted
provider records decrypted successfully before application activation.

The Mac target uses `nohmi.coopersully.me` (app), `nohmi-api.coopersully.me`
(API), and `nohmi-mcp.coopersully.me` (MCP). These names use free Cloudflare
Tunnel and Universal SSL. The retired AWS addresses remain in the frozen source configuration. Provider callbacks must be registered for the
new addresses before cutover; the migration preserves provider secrets and data.
The three new DNS records are published, with public HTTPS app, API readiness,
MCP liveness and OAuth discovery verified. The local network initially cached
negative DNS answers for the new API/MCP names; authenticated browser acceptance
is not yet recorded. Existing Google authorization and iCloud transport failures
were also present in the frozen AWS source, while Plaid synced from the Mac.

The Mac Mini is the sole production host. The previous cloud stack and its deployment
workflows are retired. Keep frozen migration evidence private and preserve all subsequent Mac
writes during recovery.

The [continuous deployment controller](../deploy/mac-mini/continuous.md) accepts
only successful exact-main push CI, builds against the dedicated production engine,
and switches with a local encrypted backup and durable recovery state. Installation
and first-main adoption are attended; application updates then require no GitHub
credential or inbound port. Controller/configuration upgrades remain attended.
The controller is installed under the dedicated production account and supervised
by `me.coopersully.nohmi.continuous`. Read its live revision, phase and maintenance
state using the private `continuous-cli.mjs status` command in the runbook; the
initial cutover revision above is historical, not a pin on later releases.
The first CI-gated main deployment completed September 9 at 16:27:47 UTC, moving
to `49d87e257ba7922814d6a0945fbea189dc1677cf` after its successful push CI. The
running LaunchAgent performed the switch; the one-use initial squash authorization
was consumed. Public app/API/MCP health passed, PostgreSQL identity and user count
matched, and all three environment files, gateway config and tunnel token retained
their pre-deployment fingerprints. Unrelated Docker Desktop services remained up.
The next normal main update to `34e31e0fe31b8f9242931c75e026f948f08da401`
completed unattended at 17:08:54 UTC after push CI run `34380016971`, with the same
health, database identity/user-count and configuration-fingerprint checks passing.
It required no bootstrap exception or manual deployment.
Offsite backups and backup alerts
were explicitly deferred by the sole user for this cutover; no new storage
subscription was activated. Local migration copies do not protect against loss
of the Mac. Startup is after the operator's login. The September 9 host audit found
sleep disabled, power-failure restart enabled, FileVault off and automatic login
configured for the existing operator. The LaunchAgent/VM restart and application
process-exit recovery were exercised with the same PostgreSQL identity and user
data. A physical host reboot remains untested. The active Wi-Fi address is DHCP;
a router reservation is not yet verified. The outbound tunnel does not require a
static LAN or public IP.

## Public API build provenance

Archived production builds include an optional `revision` in `/health/ready`, alongside the
existing ready status after the database check. Git's `export-subst` stamps only
`apps/api/src/release-revision.ts` with the exact archived commit. The installed controller's
existing `git archive` build path supplies this without a controller/configuration upgrade or a
new credential. Normal development checkouts omit revision; arbitrary environment values cannot
claim production provenance. Responses use `Cache-Control: no-store` and expose only a public
40-character Git SHA, never configuration, controller state or credentials.

The desktop release workflow waits for this ready API revision to match its CI-verified source,
and for that source to remain current main. This proves the API is serving that source and its
database check passes; it does not attest to the controller's final transaction state, unrelated
MCP operations, or provider connectivity. The private controller status remains the authoritative
operational ledger.

## Required configuration

| Variable | Purpose |
| --- | --- |
| `DATABASE_URL` | PostgreSQL connection URL |
| `EMAIL_FROM` | Verified transactional sender, for example `nohmi <noreply@example.com>` |
| `APP_BASE_URL` | Canonical browser application URL and OAuth return destination |
| `API_BASE_URL` | Canonical API URL advertised by OpenAPI |
| `API_SHUTDOWN_TIMEOUT_MS` | Bounded API quiesce budget in milliseconds; production uses `105000` within the 120-second Compose stop grace period |
| `ALLOWED_ORIGINS` | Comma-separated browser and Tauri origins |
| `APP_ENCRYPTION_KEY` | Base64-encoded 32-byte key for OAuth credentials |
| `GOOGLE_CLIENT_ID` | Google OAuth client ID; required in production and injected from Parameter Store |
| `GOOGLE_CLIENT_SECRET` | Google OAuth client secret; required in production and injected from Parameter Store |
| `GOOGLE_REDIRECT_URI` | Exact registered Google OAuth callback |
| `GOOGLE_GMAIL_PUSH_ENABLED` | Independent Gmail push gate; defaults off and fails closed unless every Pub/Sub value below is present |
| `GOOGLE_GMAIL_PUBSUB_TOPIC` | Fully qualified Gmail watch topic (`projects/.../topics/...`) |
| `GOOGLE_GMAIL_PUBSUB_SUBSCRIPTION` | Exact push subscription expected in each envelope (`projects/.../subscriptions/...`) |
| `GOOGLE_GMAIL_PUSH_AUDIENCE` | Exact HTTPS Gmail notification endpoint used as the Pub/Sub OIDC audience |
| `GOOGLE_GMAIL_PUSH_SERVICE_ACCOUNT` | Exact service-account email allowed to sign Pub/Sub pushes |
| `GOOGLE_CALENDAR_PUSH_ENABLED` | Independent Calendar watch gate; defaults off |
| `GOOGLE_CALENDAR_WEBHOOK_URL` | Exact API Calendar notification endpoint; no query or fragment |
| `ICLOUD_MAIL_IDLE_ENABLED` | Independent bounded IMAP IDLE signal gate; defaults off |
| `ICLOUD_MAIL_IDLE_CONCURRENCY` | Per-task IDLE concurrency, from 1 through 25 (default: 5) |
| `RESEND_API_KEY` | Resend API key used only for account verification and password recovery email |
| `AUTH_RATE_LIMIT_MAX_REQUESTS` | Maximum register/login/recovery attempts per source and endpoint window (default: `20`) |
| `AUTH_RATE_LIMIT_WINDOW_SECONDS` | Auth request rate-limit window in seconds (default: `300`) |
| `TRUST_PROXY` | Set only behind a trusted reverse proxy so forwarded client IPs can be used safely |
| `MCP_ALLOWED_ORIGINS` | Optional comma-separated browser origins for the public MCP endpoint; leave blank for native/agent clients |
| `MCP_RATE_LIMIT_MAX_REQUESTS` | Maximum MCP requests per bearer token and source window (default: `120`) |
| `MCP_RATE_LIMIT_WINDOW_SECONDS` | MCP request rate-limit window in seconds (default: `60`) |
| `MCP_TRUST_PROXY` | Set only when the MCP endpoint sits behind your trusted reverse proxy |
| `MCP_PUBLIC_URL` | Canonical public MCP origin, for example `https://mcp.example.com` |
| `MCP_RESOURCE_URL` | Canonical MCP resource URI, normally `https://mcp.example.com/mcp` |
| `MCP_INTERNAL_SECRET` | Random 32+ character secret shared only by the API and MCP containers |
| `AGENT_SKILL_SOURCE_URL` | Optional public source override for the nohmi setup compatibility reference. Blank derives the versioned website URL from `APP_BASE_URL`; an override must contain the configured immutable revision. |
| `AGENT_SKILL_VERSION` | Semantic version advertised for the exact optional setup reference |
| `AGENT_SKILL_REVISION` | Immutable source identifier embedded in `AGENT_SKILL_SOURCE_URL`, such as a Git commit or release digest |
| `REGISTRATION_MODE` | Must be `invite` in production; the API refuses to boot in open mode |
| `OWNER_EMAILS` | Comma-separated email addresses allowed to issue invitations |
| `X_CLIENT_ID` | X OAuth 2.0 client ID |
| `X_CLIENT_SECRET` | X OAuth confidential-client secret (if configured) |
| `X_REDIRECT_URI` | Exact registered X OAuth callback |

Generate the encryption key outside the repository and store it in the deployment platform's secret manager. Rotating it requires reauthorizing currently connected accounts.

The production API configuration lives in the private Mac runtime files. Set both
`EMAIL_FROM` and `RESEND_API_KEY` for email verification and password recovery. The
API requires both `GOOGLE_CLIENT_ID` and `GOOGLE_CLIENT_SECRET` at startup.

Production requires invite-only sign-up and refuses to start in open mode or
without at least one `OWNER_EMAILS` address. An owner signs in, opens Settings →
Invitations, creates a one-time code (optionally bound to a friend's email), and
shares the code privately. Codes are hashed at rest, expire after 14 days by
default, and cannot be reused.

The application has an in-process authentication rate-limit backstop. Configure an equivalent shared rate limit at the public edge before running more than one API replica. Never expose PostgreSQL or container-only ports; place the API behind the same authenticated HTTPS edge used by the web app.

## External dependency readiness

Runtime configuration is necessary but not sufficient evidence that an external capability works.
Boot validation can prove that a value exists and has the expected shape; it cannot prove that the
credential is current, has the required scope or role, names the intended resource, has a
registered callback, or is reachable from the deployed task.

Before enabling a new or changed external capability in production, use the boundary record in
[`engineering/external-boundary-reliability.md`](engineering/external-boundary-reliability.md) and
verify:

1. the intended environment receives the correct secret and non-secret configuration without
   exposing either value;
2. provider consent, scopes, roles, callback/webhook registration, and resource policies authorize
   the exact operation;
3. DNS, TLS, proxy, protocol, ingress, egress, and port rules permit the path from the deployed
   runtime;
4. caller deadlines, downstream timeouts, retries, pagination, payloads, concurrency, and rate
   limits have a bounded end-to-end budget;
5. partial success, process loss, duplicate delivery, stale work, rollback, and manual repair leave
   durable, observable state; and
6. a least-privileged, non-destructive production smoke proves the capability after deployment,
   with a request or operation identifier that can be correlated in redacted logs.

Record “configured,” “authorized,” “reachable,” and “verified” separately in deployment evidence.
Never claim all integrations are healthy from secret inventory or process health alone.

## Images

The root Dockerfile has `api`, `mcp`, and `web` targets. The API image runs migrations before accepting traffic, runs as an unprivileged user, and exposes liveness/readiness endpoints. The web target uses unprivileged Nginx with immutable asset caching and SPA fallback.
The MCP image binds to all container interfaces, requires a nohmi bearer token for every protocol request, and exposes only an unauthenticated liveness endpoint. The endpoint is meant to be public: terminate TLS at the edge, rate-limit it there, and keep bearer tokens out of query strings and logs. Browser-originated MCP requests can be restricted with `MCP_ALLOWED_ORIGINS`; native and agent clients do not send an Origin header and remain supported.

## MCP OAuth

The public MCP endpoint publishes protected-resource metadata and directs clients to nohmi's OAuth authorization server. A person signs in to nohmi once and consents to the MCP client; Google, iCloud, and other connected services remain internal to that nohmi account. The consent screen names the registered client and translates every requested scope into a user-facing permission. OAuth clients use dynamic registration, exact redirect-URI matching, S256 PKCE, five-minute one-time authorization codes, one-hour MCP audience-bound access tokens, and rotating refresh tokens. Do not reuse `MCP_INTERNAL_SECRET` outside the API and MCP containers, and use distinct values per environment.

The authenticated connection-guide API derives its MCP URL from
`MCP_RESOURCE_URL` and its optional skill-reference link from
`APP_BASE_URL` plus the checked release path when `AGENT_SKILL_SOURCE_URL` is
blank. It publishes `AGENT_SKILL_VERSION` and `AGENT_SKILL_REVISION` beside that
link and refuses an override that does not contain its revision. The web build
copies the repository-owned skill tree to
`/skills/nohmi-setup/v0.3.0/`, with `SKILL.md` as the advertised entrypoint. A
self-contained release path is served read-only and cached as immutable by the
production web edge; publishing changed bytes requires a new release path. A
self-hosted deployment may publish its own public, immutable artifact URL and
matching version/revision as one release unit. Keep the app, MCP, and optional
skill override aligned with the deployed environment so Settings never teaches
a host to use a staging, local, or changing endpoint.

The checked release identity lives in
`packages/domain/src/personal-os-setup-release.json`. Runtime defaults read that
manifest, and `pnpm lint` fails if `.env.example` or Compose advertises a
different tuple. Change the manifest and both deployment projections together
for every release.

### Upgrade from an earlier official release

Older local installs may retain either former authoritative GitHub URL in
`.env`: the mutable `main` directory, the first commit-pinned directory, or the
nohmi-hosted v0.1.0 path. Setup and Start recognize only those exact legacy
official values or a blank derived source paired with known legacy metadata.
They remove the override and write the current manifest version/revision so the
URL follows the environment's canonical `APP_BASE_URL`. The migration is
idempotent. The API applies the same narrow compatibility normalization so a
container or production process that does not use the Codex lifecycle can boot
during rollout.

Custom URLs, including custom URLs ending in `/main` or `/latest`, are never
rewritten as a nohmi release. Deployments with a custom source must set all three
values to a matching immutable tuple; invalid or incomplete custom
configuration continues to fail startup. A legacy official URL paired with
explicit, conflicting version metadata is also preserved for validation rather
than silently overwritten.

### Optional setup-reference distribution boundary

nohmi setup is driven by the authenticated `get_nohmi_setup` MCP tool. The hosted
skill is an optional compatibility reference, not a prerequisite or completion
signal. nohmi publishes its configured artifact identity but does not fetch or
install it. A host may read the versioned website tree over public HTTPS without
a nohmi credential. A denied, unreachable, rate-limited, or malformed reference
must not block a host that can call `get_nohmi_setup`; it cannot grant more nohmi
scope or activate a profile or rule. The host owns its download timeout, cache,
and installation error, while the deployment owner repairs the published
artifact or advances to a new immutable release.

Configuration validation proves that the guide names a source, semantic
version, and revision and that the URL embeds the revision. For the official
release, the versioned website path is an append-only release artifact copied
from the repository skill tree during the web build. A server can still return
different bytes at a version-looking URL, so local tests and API readiness do
not prove immutability, public reachability, or compatible-host installation.
Release evidence must separately record an HTTPS fetch from outside the runtime
and one least-privileged `get_nohmi_setup` invocation in a supported host. A skill
install smoke is useful compatibility evidence, but it is not required setup
evidence.

Build with the public API address compiled into the PWA:

```bash
docker build --target web --build-arg VITE_API_BASE_URL=https://api.example.com -t personal-os-web .
docker build --target api -t personal-os-api .
docker build --target mcp -t personal-os-mcp .
```

## Health and logs

- `GET /health/live` confirms the service is running.
- `GET /health/ready` checks PostgreSQL and includes the build revision when stamped.
- API request logs carry a request ID, method, path, status, and duration.
- Connector state includes the last sync time and redacted failure information.

Use the Mac controller's deployment and diagnostic commands for production evidence.
Keep tokens, cookies, OAuth callbacks, credentials, and provider payloads out of logs.

## Connector configuration

Provider calls have a bounded request timeout. Connection routes return before
source discovery, pagination, projection, and initial synchronization. Preserve
the asynchronous boundary described in [connector reliability](engineering/connector-reliability.md).

| Provider transport | Destination port |
| --- | ---: |
| HTTPS APIs, OAuth, CalDAV, and Resend | TCP 443 |
| iCloud Mail IMAP over TLS | TCP 993 |
| iCloud Mail SMTP submission with STARTTLS | TCP 587 |

### Google

Register the exact public `GOOGLE_REDIRECT_URI` in Google Cloud. Request Calendar read/write and user email scopes. OAuth state is random, user-bound, one-time-use, and expires after ten minutes. Use separate OAuth clients and encryption keys for development and production.

Treat a working client ID and secret as configuration evidence, not proof that Google OAuth is
ready for people outside the development team. Before enabling Google connections in production:

- use a dedicated production Google Cloud project and OAuth client, set the consent screen to
  **In production**, and configure support/developer contacts plus verified application, privacy,
  and terms URLs on owned domains;
- reconcile the consent-screen scope inventory with the exact scopes requested by the API, then
  obtain Google's approval for every sensitive or restricted scope;
- when Gmail restricted-scope data is accessed or stored by nohmi's servers, complete Google's
  required security assessment and assign an owner and renewal date for its annual recurrence;
- retain non-secret evidence of the production project, publishing status, approved scopes,
  verification decision, assessment status, owner, and renewal date in the release record; and
- prove with an account that is not a configured test user that the standard Google consent screen
  appears without a **Google hasn't verified this app** warning, the callback returns to nohmi, and
  both Mail and Calendar reach **Ready**.

An unverified-app click-through is useful only for explicitly authorized development/test access.
It is a production release blocker, even when the client credentials, callback, and connector sync
all work. Follow Google's current [OAuth app verification
requirements](https://support.google.com/cloud/answer/13464321) and [restricted-scope production
readiness guidance](https://developers.google.com/identity/protocols/oauth2/production-readiness/restricted-scope-verification).

The OAuth callback persists the authorized account and returns to the browser before initial
Calendar discovery and provider synchronization complete. Initial sync continues asynchronously;
provider failures remain visible on the connector account and can be retried manually. Keep the
callback itself below the public edge timeout instead of extending the timeout to cover provider
bootstrap work.

#### Gmail and Calendar low-latency signals

Keep `google_gmail_push_enabled` and `google_calendar_push_enabled` false until their independent
production evidence is complete. Gmail requires all of the following in the same production Google
Cloud project:

1. a Pub/Sub topic with `gmail-api-push@system.gserviceaccount.com` granted only
   `roles/pubsub.publisher` on that topic;
2. a push subscription targeting the exact
   `https://api.<domain>/v1/connectors/google/gmail/notifications` endpoint;
3. Pub/Sub authenticated push configured with one dedicated service account, permission for the
   Pub/Sub service agent to mint its OIDC token, and the exact endpoint URL as audience;
4. the qualified topic, subscription, audience, and service-account identity entered as
   non-secret Mac runtime values; and
5. OAuth publishing, restricted-scope verification, and any required Gmail security assessment
   completed for the same project.

Calendar push requires the exact public Calendar notification URL and successful watch creation for
the calendar list plus every selected calendar. Google does not sign Calendar webhook bodies, so nohmi
accepts only an exact durable channel ID, resource ID, hashed random channel token, and strictly newer
message number. Both webhook handlers acknowledge only after their coalesced trigger commits.

Before enabling either gate, record non-secret command/output evidence for topic IAM, subscription
push/OIDC configuration, expected audience/service-account identity, the deployed runtime configuration names, TLS reachability, a notification trigger, recovery
through reconciliation, renewal before expiry, and redacted diagnostics. Keep provider
payloads, tokens, and mailbox addresses out of evidence.

### Apple iCloud

iCloud uses the person's Apple Account email and an app-specific password. Calendar traffic uses
CalDAV over HTTPS; Mail reads and inbound projection use IMAP over TLS on port 993. Human-confirmed
plain-text Mail delivery uses authenticated SMTP submission with STARTTLS on port 587. The connect
response confirms that the encrypted account was saved, then Calendar discovery and Mail sync run
asynchronously. Invalid credentials or unavailable Apple services leave the account visible with an
error so the person can retry or reconnect without holding the original request open.

When `icloud_mail_idle_enabled` is true, each claimed account receives a bounded 25-minute IMAP IDLE
session subject to the configured per-task concurrency. IDLE events only enqueue durable work;
transport failure retries the listener without changing account health, while positive Apple
authentication rejection requests reconnect. Prove listener renewal, shutdown closure, a controlled
Mail change, and scheduled fallback before enabling this gate in production.

### X Bookmarks

Create an X OAuth 2.0 app, register the exact public `X_REDIRECT_URI`, and set its client ID (plus client secret for a confidential client). The connector requests only `bookmark.read`, `tweet.read`, `users.read`, and `offline.access`. After connecting in **Settings → Connections**, select one bookmark folder. nohmi stores the OAuth refresh token encrypted, projects only that folder's posts, and exposes the projection to agents through the `bookmarks:read` scope and the `list_x_bookmarks` MCP tool. It never writes to X.

## Twilio texting configuration

Create one toll-free Messaging Service sender and one Verify Service. Point the
Messaging Service inbound webhook to
`https://api.<domain>/v1/webhooks/twilio/inbound`; status callbacks are supplied
per message. Configure the five `TWILIO_*` values and enable
`TEXTING_ENABLED` only after toll-free verification is ready. Keep Twilio's
provider opt-out filtering enabled. nohmi mirrors STOP/START locally, accepts
Twilio Advanced Opt-Out classifications when configured, and treats provider
error 21610 as authoritative. Follow the production-evidence checklist in
[`texting-operations.md`](product/texting-operations.md) before rollout. Publish and verify the
[public documentation and Twilio submission evidence](engineering/public-documentation.md),
including policy URLs, authenticated opt-in screenshots, and configured HELP/confirmation responses,
before submission. Toll-free verification and A2P 10DLC campaign registration are distinct; choose
based on the actual sender type.

## Backups and rollback

Use the Mac [continuous deployment and recovery runbook](../deploy/mac-mini/continuous.md)
for encrypted backups and release rollback. Preserve all writes made since the chosen backup.
Rehearse recovery on a separate empty engine before switching production traffic.
