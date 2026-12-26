# Attended nohmi Mac production cutover

Status: the attended public cutover was executed September 9, 2026. The Mac is
the authoritative writer from 14:56:22 UTC, initially using application revision
`fba5bc5c39f291f792bdda85fcb3d519a06c05b0`. All 89 frozen-source relation counts
and the migration ledger matched on restore; 27 encrypted provider records were
verified. The rehearsed skipped-task repair was applied before activation.
Public app, API readiness, MCP liveness, OAuth discovery, and unauthenticated
access rejection are verified over HTTPS. Authenticated browser acceptance is
still pending; the local network initially cached negative API/MCP DNS responses.
The Mac Mini is the sole production host. The previous deployment workflows were
removed and the frozen migration evidence is preserved privately.
See [continuous production](continuous.md) for CI-gated main updates, maintenance,
installation and recovery.
The [attended cutover plan](../../docs/implementation/plans/2026-09-08-attended-mac-cutover.md) and
[continuous deployment plan](../../docs/implementation/plans/2026-09-09-mac-continuous-production.md) record the original migration.

## What runs where

The Mac also hosts Halara and other programs. Leave their services, ports, storage,
and Docker Desktop context alone. Production uses the `nohmi-production` macOS
account, its `nohmi-production` Colima profile, and an explicit socket. No production
container publishes a host port. Only Cloudflare Tunnel reaches the gateway; the
gateway routes the new nohmi app/API/MCP hostnames. PostgreSQL is on an internal
network and a named Linux volume. Application containers retain their existing
migrations and schedulers; starting API permits writes immediately.

Cloudflare operator access uses the official `cloudflared tunnel login` flow and
the operator account's owner-only `~/.cloudflared/cert.pem`. This long-lived
credential can manage account tunnels and DNS routes only for its authorized zone.
The application uses the `nohmi.xyz` zone and the previous names use `coopersully.me`; it is not an application credential. Revoke it through
Cloudflare's profile API-token settings when no longer needed. The dedicated
remotely managed tunnel is `nohmi-mac-mini-production`. Its separate `tunnel-token`
may run only that tunnel and must be the only Cloudflare credential mounted in
production. Never reuse or modify `halara-mac-mini`.

Preparing the tunnel's ingress configuration does not change DNS or publish the
application. The approved public origins are `https://nohmi.xyz` (landing and
documents), `https://app.nohmi.xyz` (the app),
`https://api.nohmi.xyz`, and `https://mcp.nohmi.xyz`.
These single-level names fit the zone's free Universal SSL wildcard; no Advanced
Certificate Manager subscription is needed. Verify actual TLS after provisioning
the new proxied tunnel CNAMEs. Keep the live sender verification records in place.

### Previous addresses

nohmi moved from `nohmi.coopersully.me`, `nohmi-api.coopersully.me` and
`nohmi-mcp.coopersully.me`. Installed apps, agent connections and provider callbacks still use
those names, so keep their DNS records and tunnel ingress.

- The previous API and MCP names keep serving. OAuth tokens issued for them stay valid for
  their original audience; Settings lists and revokes them with the current ones.
- The gateway sends agent sign-in (`/oauth/authorize`) on the previous API name to
  `api.nohmi.xyz`, which opens the approval page on the current website. Provider callbacks
  use stored state and are served on either name.
- A finance notification read through the previous API name links to the previous website,
  because an installed iPhone app opens only the website it was built for.
- The previous website name redirects to `app.nohmi.xyz` with the path and query. It still serves
  `/.well-known/` and the worker scripts directly, which cannot follow a redirect.
- `prepare` writes the `LEGACY_*` values and allows both website origins for a new runtime. It
  never changes a prepared runtime, so an existing one needs the edits below.

### The app's own address

The app moved from `nohmi.xyz` to `app.nohmi.xyz`; `nohmi.xyz` keeps the landing page and the
documents. One web image serves both, and `deploy/nginx.conf` in that image decides by host name, so
the gateway only passes the new name on. Links to app pages on `nohmi.xyz` redirect to the app.

To move a running host, follow the steps below with these differences:

1. Add DNS and tunnel ingress for `app.nohmi.xyz` only.
2. Install the merge commit's controller files and `gateway.conf`. In `api.env` set `APP_BASE_URL` to
   `https://app.nohmi.xyz` and add it to `ALLOWED_ORIGINS`, keeping `https://nohmi.xyz` for the
   waitlist form. In `mcp.env` set `APP_BASE_URL` and add the new origin to `MCP_ALLOWED_ORIGINS`.
3. Nothing changes for the API and MCP names, provider callbacks or the installed apps' sessions.

An installed iPhone app opens only finance notification links for the address it was built with, so
ship a new iPhone build right after. Going back restores the same files together.

#### Move a running host

The installed builder compiles the website's API address, and nothing rebuilds a revision that is
already deployed. Install the new controller before it can deploy the merge commit.

1. Add DNS and tunnel ingress for the new names, including the website and `www`. They answer 404
   until step 7, and the previous names keep working.
2. Confirm no operation is running, then unload the continuous controller. The current release
   keeps serving. Merge, and wait for the merge commit's push CI to pass.
3. Copy `api.env`, `mcp.env`, `gateway.conf`, `config.json`, `compose.json`, `activation.json`,
   `continuous-state.json` and the installed controller folder to a private backup. Record the running image names.
4. Install the merge commit's `deploy/mac-mini` files as the controller, and the same
   `gateway.conf` in the runtime with mode 0444.
5. In `api.env` set `API_BASE_URL`, `APP_BASE_URL`, `MCP_RESOURCE_URL` and `ALLOWED_ORIGINS` (both
   websites), and add `LEGACY_API_BASE_URL`, `LEGACY_APP_BASE_URL` and
   `LEGACY_MCP_RESOURCE_URL`. If set, `PLAID_WEBHOOK_URL`, `GOOGLE_GMAIL_PUSH_AUDIENCE` and
   `GOOGLE_CALENDAR_WEBHOOK_URL` must match the new API address or the API will not start; change
   the Pub/Sub subscription's audience at the same time. Keep `GOOGLE_REDIRECT_URI` and
   `X_REDIRECT_URI` until the provider consoles list the new callbacks.
6. In `mcp.env` set `APP_BASE_URL`, `OAUTH_AUTHORIZATION_SERVER_URL`, `MCP_PUBLIC_URL`,
   `MCP_RESOURCE_URL` and `MCP_ALLOWED_ORIGINS`, and add `LEGACY_MCP_PUBLIC_URL` and
   `LEGACY_OAUTH_AUTHORIZATION_SERVER_URL`. `environmentFiles` in `compose.mjs` has the values.
7. Run the new controller's `cli.mjs check` while the old release still serves. It catches a
   gateway or Compose mismatch, not a wrong environment value, so reread the edited URLs. A wrong
   value stops the API only after the old release has stopped.

   Load the controller only once push CI is green for the merge commit or a newer one. Before
   that it falls back to the newest green commit, which would run old code with the new values.
   It then builds the merge commit with the new addresses, backs up, and recreates the
   application and gateway.
8. Confirm the served website bundle calls `https://api.nohmi.xyz`, and check sign-in, agent
   connections, app links and redirects on both sets of names.

To go back:

1. Unload the controller and keep it unloaded until main has a newer commit that is safe to
   deploy with the old addresses, such as a revert. Otherwise it deploys the merge commit again.
2. Stop the application. Restore the backed-up environment files, gateway, `config.json`,
   `compose.json`, `activation.json` and controller together. Do not mix them with the new ones:
   the previous images reject agent connections under the new values.
3. Keep the database. If the merge commit added a migration, confirm the previous images accept it.
4. Archive the current `continuous-state.json` outside its active path, as
   [recovery](continuous.md#transaction-maintenance-and-recovery) describes. Run `check`, then
   `publish`.
5. `nohmi.xyz` and `www` answer 404 again until the next attempt. Remove their DNS records if
   that is not wanted.

Website sessions and agent connections made on the new names stop working after a rollback. The
website redirect is temporary (302), so browsers do not keep it.

Browser storage does not follow a redirect. Before the move, check that no mail send is
unconfirmed; device-only website preferences start fresh on the new address.

Remove the previous names only after App Store review of build 21 ends, every tester has a
build that uses `api.nohmi.xyz`, provider consoles list only the new callbacks, and no agent
connection uses the previous MCP address.

Prepare with the recorded Mac production configuration, including the canonical public
origins, registered provider callbacks, and the verified sender. Preserve the encryption key.
`PLAID_IOS_REDIRECT_URI` is forwarded to the API only when present. Leave it unset until the URI is
allowed in the Plaid dashboard and opens the iPhone app as a universal link; see "iPhone Plaid
Link" in `docs/engineering/external-boundary-reliability.md`.
`PLAID_WEBHOOK_URL` is forwarded the same way. Its only valid value is
`https://api.nohmi.xyz/v1/webhooks/plaid`; the gateway already routes every API path,
so no tunnel or gateway change is needed. See "Plaid transaction webhooks and sync on open" in
`docs/engineering/external-boundary-reliability.md` for the rollout order.
Check any configured Plaid return URL, webhooks, and push audiences separately;
rewriting a local value does not change provider registrations. Existing provider
credentials and data remain intact. People sign in to the website again after an origin
change; agent connections on a previous address listed above keep working. Finish any in-flight OAuth attempt before the
writer freeze, or restart it after cutover.

All newly provisioned Mac runtime identities use `nohmi-production`: the macOS
account and home, Colima profile, runtime directory, and Compose project. The
operator must verify the actual account home before provisioning and use the current runtime configuration.

## Prepare the permanent runtime

Provision the dedicated macOS account and Colima profile without touching other
services. Start with 4 GiB VM RAM / 2 CPUs; measure actual memory headroom with the
other services running. Use the console's normal privileged setup when required;
do not weaken account permissions to automate it. Record disk headroom and test
restart after logout/reboot with the intended login arrangement before cutover.

### Host startup and operator access

The attended host uses the existing `anchor` login to supervise Colima, which runs
as the non-admin `nohmi-production` account. The owner-approved sudoers rule grants
`anchor` password-free commands **only as `nohmi-production`**, not root or other
accounts. Verify with `sudo -n -H -u nohmi-production id`; `-H` selects the actual
production account home. Never place a macOS password in scripts or environment files.

`me.coopersully.nohmi.colima.plist` is the checked-in LaunchAgent configuration.
Install it in `/Users/anchor/Library/LaunchAgents/` and create its private log
directory `/Users/anchor/Library/Logs/nohmi-production` first. It starts the named
profile in the foreground with 2 CPUs, 4 GiB RAM, and a 24 GiB container-data disk.
Only `/Users/nohmi-production/nohmi-production` is mounted into the VM; SSH-agent
forwarding, host port forwarding, and automatic context switching stay disabled.
Release code and migration inputs live outside that mount, in the production
account's private `releases/` and `migration/` directories.

The Docker **client and Compose plugin** come from the already installed Docker
application; nohmi connects only to its Colima socket, never the Docker Desktop
engine. `docker-client.json` configures the plugin path in the new production
account's `.docker/config.json`. Do not overwrite an existing client configuration
or change the operator's shared Docker context. Keep `/usr/local/bin` in the
operator command PATH along with `/opt/homebrew/bin`.

Operate the supervisor as `anchor`:

```sh
launchctl bootstrap gui/501 /Users/anchor/Library/LaunchAgents/me.coopersully.nohmi.colima.plist
launchctl print gui/501/me.coopersully.nohmi.colima
launchctl bootout gui/501/me.coopersully.nohmi.colima
```

Verify the operator UID rather than assuming `501` on another host. Before
maintenance, unload the LaunchAgent and wait for Colima to stop; do not fight the
loaded supervisor by repeatedly stopping its VM. Unloading retains PostgreSQL's
Linux volume. Re-bootstrap to start it again. Already activated application
containers then follow their Docker restart policies.

This is **startup after operator login**, not a pre-login system daemon. The
September 9 audit found FileVault off, automatic login set to `anchor`, sleep
disabled and power-failure restart enabled. If those login settings change, startup
may require an attended login. LaunchAgent/VM stop/start restored all six containers
with the same PostgreSQL identity and one user; a real API process exit also
recovered through Docker's restart policy. This is not proof of a full physical
reboot, which remains untested to avoid interrupting unrelated services.

The active Wi-Fi interface currently uses DHCP. Reserve its actual lease MAC in
the router after owner login; do not invent a static address or assume the Ethernet
hardware address is the active Wi-Fi lease identity. A reservation is not yet
verified. Cloudflare Tunnel uses outbound connections and does not depend on a
fixed LAN/public IP or router port forwarding.

Build API/MCP/web from one recorded, clean full Git commit using the checked-in
Dockerfile and production `VITE_API_BASE_URL=https://api.nohmi.xyz`. Label
images `org.opencontainers.image.revision` with that commit. `build.mjs FULL_COMMIT
/PRIVATE/new-images.json` automates clean committed-source extraction and all three
build targets (preserving source file read permissions). Inspect the built image
IDs; do not put mutable tags in runtime configuration. Pull and inspect immutable
PostgreSQL 17, nginx-unprivileged gateway, and cloudflared image digests. Match the source database
encoding/collation; select a compatible PostgreSQL image, not merely a matching
major version. Inspect application image labels against the recorded revision.

Create owner-only `config.json` (0600) in a private runtime directory (0700) ending
in `/nohmi-production`, outside every checkout. Its fields are:

```json
{
  "version": 1,
  "root": "/Users/nohmi-production/nohmi-production",
  "dockerHost": "unix:///Users/nohmi-production/.colima/nohmi-production/docker.sock",
  "revision": "FULL_40_CHARACTER_COMMIT",
  "postgresMajor": 17,
  "backupRecipient": "age1PUBLIC_RECIPIENT",
  "images": {
    "api": "sha256:IMAGE_ID",
    "mcp": "sha256:IMAGE_ID",
    "web": "sha256:IMAGE_ID",
    "postgres": "postgres@sha256:DIGEST",
    "gateway": "nginxinc/nginx-unprivileged@sha256:DIGEST",
    "tunnel": "cloudflare/cloudflared@sha256:DIGEST"
  }
}
```

```sh
node deploy/mac-mini/cli.mjs prepare /PRIVATE/config.json /PRIVATE/mac-source.json
node deploy/mac-mini/cli.mjs check /PRIVATE/config.json
node deploy/mac-mini/cli.mjs database /PRIVATE/config.json
```

`prepare` refuses to overwrite credentials. Raw Compose environment files preserve
literal `$` and `#` values. Keep the existing `APP_ENCRYPTION_KEY` unchanged.

Configure a dedicated Cloudflare Tunnel and its 0600 `tunnel-token` file. All three
new hostnames route to `http://172.30.253.2:8080`, preserving Host. Confirm edge
certificate coverage for the single-level names, HTTPS redirects, and request limits
before changing DNS. Do not repurpose Halara's tunnel. Validate SMTP/IMAP, OAuth,
webhooks, MCP discovery/streaming, and background synchronization through the real
home-network path; a health endpoint cannot prove those capabilities.

## Recovery

To recover a local encrypted backup, download its `.dump.age` and matching
`.dump.age.json` manifest into a private directory, then run:

```sh
node deploy/mac-mini/unseal.mjs /PRIVATE/backup.dump.age /PRIVATE/escrowed-age-key.txt /PRIVATE/new-recovery.dump
node deploy/mac-mini/cli.mjs restore /PRIVATE/recovery-config.json /PRIVATE/new-recovery.dump
```

Use a genuinely separate empty Docker engine/database (for example a fresh recovery
host, or a new isolated Colima home containing its own `nohmi-production` profile).
Never reuse the old production volume. Recovery manifests retain `mode: recovery`;
do not rename them to `final-frozen`. After verifying data and stopping every old
writer, activate with `--previous-writers-stopped`. Do not activate an old backup while a newer live database
still contains unpreserved writes. `rehearse.mjs` also accepts recovery backups;
its optional final argument is an age identity path for exercising local
backup/encryption/decryption before a second empty-target restore.

A restore rehearsal against the active schema baseline validates the archived
ledger, then runs any later pending SQL in a transaction that is rolled back.
For a backup predating the baseline boundary, use the immutable release and task
repair documented in the [migration policy](../../docs/engineering/database-migrations.md)
to finish that historical chain in a disposable rehearsal first. Run historical
repair from a source checkout containing the archived commit. The installed
controller directory contains runtime tools and has no source archive.

## Operations and remaining gates

`status` is read-only. `start` requires previous activation; `stop` selects exact
project/root/service Docker labels and does not require working release files or
images. It retains the database. `backup` accepts an activated or successfully
restored database and creates an age-encrypted custom-format dump and hash manifest,
removing its temporary plaintext dump. It currently creates a **local** backup only.
The continuous controller deletes old ones, see **Bounds and evidence** in `continuous.md`.
Offsite upload, key escrow, hourly scheduling, missed-backup alerting,
and an offsite restore are deferred by the owner, not completed capabilities or
gates for this initial cutover.
Escrow the age private key and an encrypted provider-configuration export outside
this Mac; the database alone cannot recover encrypted OAuth credentials.

Operations share an exclusive lock. After a crash, inspect `operation.lock` and
confirm its process is gone before removing that exact lock. Never purge a populated
production volume to retry restore. Use a separate recovery runtime. Deployment
updates and schema changes remain attended, with a fresh backup and rollback plan.

Run `pnpm test:mac-production` and `pnpm verify`. Tests are implementation evidence,
not proof of Cloudflare authority, public certificates, real callbacks, startup
recovery, or offsite restore. Record each live gate separately.

## Static web delivery and the Cloudflare edge

`deploy/nginx.conf` serves the web output by the contract in each output's
`/static-output.json`; `node deploy/check-static-output.mjs <output>` checks it in the
production nginx image. Hashed trees (`/_expo/`, `/assets/`, `/skills/`) are immutable;
everything else, including `/sw.js`, `/expo-sw.js` and `/register-pwa.js`, is
`Cache-Control: no-cache`. A missing path with a file extension is a 404, never the shell.
`/sw.js` keeps shipping indefinitely as the retiring worker. Never send `Clear-Site-Data`
with `"storage"` or `"*"`: it would wipe queued mail sends and edit recovery.

The Cloudflare zone is configured outside this repository. It must respect origin
`Cache-Control` for those three worker scripts: no Cache Rule, Page Rule or Edge Cache TTL
may give them an edge TTL, and "Browser Cache TTL" must stay "Respect existing headers".
An edge-cached worker script would keep browsers on a stale worker after a release.
Verify this on the live zone when the Expo export first ships: request each script twice
and confirm `cf-cache-status` is not `HIT` with a stale body.

`deploy/mac-mini/build.mjs` builds the stamped Expo export on the Mini host, not in the Docker VM:
the export needs about 5 GB of memory and the VM, which also runs the live services, has 4 GB. It
installs the commit's locked packages with Corepack's pnpm in its private temporary directory,
exports with two workers, and passes the result to the `web` image as the `web-export` build
context. The host therefore needs `corepack` and access to the npm registry. The installed packages
alone measured 1.4 GB, so the build refuses to start with less than 6 GiB free on the host. The commit's
own build scripts run on the host as `nohmi-production`, outside Docker, with the controller's
environment; the controller passes only commits on main with green CI to this step.

## Diagnostics and centralized monitoring

`node deploy/mac-mini/cli.mjs diagnostics /absolute/private/config.json` returns a bounded read-only
snapshot of host/container resources, restart/OOM state and sanitized connector events. Missing
readings are listed explicitly; the configured revision is not proof of the deployed revision.
See [Grafana Cloud setup](../observability/README.md) for optional historical metrics and logs.
### Edge addresses during host recovery

The gateway retains `172.30.253.2` and the tunnel uses fixed address `172.30.253.3`
on the private `172.30.253.0/29` edge network. Both must remain explicit: Docker
restart policies can start the tunnel before the gateway after a VM reboot,
regardless of Compose `depends_on`. A dynamically addressed tunnel previously
claimed the gateway address and prevented its startup.

For an existing installation, pause deployment through the supported maintenance
command and unload its controller before updating the installed Compose generator
and runtime Compose model together. Preserve private environment files, tunnel
token, images, and database volume. Recreate only the tunnel container to apply its
fixed endpoint; changing a file does not change an existing container's network
request. Validate the installed model with `cli.mjs check`, resume with `publish`,
and reload the controller. Verify the adverse order explicitly: stop tunnel and
gateway, start the tunnel first, then the gateway; inspect their addresses and
check public app/API/MCP health after the tunnel reconnects. Do not use Compose
`down --volumes` or recreate the database. This tests the network allocation
boundary; a full no-login host reboot remains separate evidence.
