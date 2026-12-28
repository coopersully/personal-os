# Move nohmi to nohmi.xyz

Cooper asked on December 24, 2026 for the production site and apps to use nohmi.xyz.
The website uses `nohmi.xyz`, the API `api.nohmi.xyz` and agents `mcp.nohmi.xyz`.

Constraint: iPhone build 21 is in Apple review and calls `nohmi-api.coopersully.me`. That address
must keep serving the API until review ends and testers have a newer build.

## Code

- [x] Web, Mac, iPhone, API, MCP, gateway, build and smoke checks use the new names.
- [x] The previous API and MCP names keep serving, including existing agent connections.
- [x] The previous website name redirects, except app-link and worker files.
- [x] iPhone and Mac sessions carry over to builds that use the new API name.
- [x] Independent review. Its findings on build 21 links, saved Mac records, cutover order and
      rollback are fixed or recorded below.
- [x] Complete verification.

## Cutover

Follow [Move a running host](../../deploy/mac-mini/README.md#move-a-running-host).

- [x] Add DNS and tunnel ingress for `api.nohmi.xyz` and `mcp.nohmi.xyz`.
- [x] Unload the controller before the merge, back up the runtime configuration and install the reviewed controller and gateway.
- [x] Set the new origins, then point `nohmi.xyz` and `www` at the tunnel and retire the parking
      redirect. Keep the mail records.
- [x] Confirm no mail send is unconfirmed. Device-only website preferences and drafts kept in the
      browser do not move; this loss is accepted.
- [x] Check health, existing agent connections, app-link files and redirects on both sets of names.
      Production switched on December 25, 2026 with `ab3d3d617`.
- [ ] Sign in on the new website with a real account.
- [ ] Remind testers that new nohmi.xyz links open Safari until they have a newer iPhone build.
- [x] Ship iPhone and Mac builds that use the new names. Mac 0.1.136 was released on December 28,
      2026, and iPhone builds made since the move call `api.nohmi.xyz`.

## Provider settings

- [x] Register `https://api.nohmi.xyz/v1/connectors/google/callback` with Google. Registered on
      December 28, 2026; production uses it from the next deploy.
- [ ] Register the X callback if X is used. It stays on the previous API name, which still serves it.
- [ ] Point the Twilio inbound address at the new API name. Both are accepted.
- [ ] Verify nohmi.xyz with the email sender, then change the From address.

## Remove the previous names

- [ ] Meet the exit condition in [previous addresses](../../deploy/mac-mini/README.md#previous-addresses).
