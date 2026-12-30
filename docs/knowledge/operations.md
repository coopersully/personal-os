# Operations and ways of working

How nohmi is built, shipped and run, as agreed in December 2026. Repository policy in `AGENTS.md`
and `docs/engineering/` wins where this page is less precise.

## Where things live

| What | Where |
| --- | --- |
| Code | `coopersully/personal-os` (public pnpm/Turbo monorepo: api, mcp, mobile, web, desktop) |
| Product decisions | This knowledge base, `docs/product/`, `docs/specs/`, `docs/design/` |
| Work tracking | Markdown checklists in `docs/issues/` and `docs/engineering/issues/` |
| Company wiki | Notion "Projects / nohmi" (one hub; no task lists or status there) |
| Production | One Mac Mini since 2026-09-09 (app, API and MCP endpoints) |
| Dev machine | Cooper's MacBook Pro, `~/Projects/personal-os`, one git worktree per thread |

## Merge authority and approvals

These are dated instructions for earlier assignments. For current work follow the
[repository rules](../../AGENTS.md) and the authority of the specific assignment.
A planning chat or implementation worker receives no merge authority from this history.

- Dec 7: Cooper granted the agent admin on the repository. "Merge what you can."
- Dec 9: merge any finished, clean PR automatically.
- Dec 10: "You have full authentication to merge PRs yourself from now on."
- Dec 14 to 15: never wait on Cooper for consolidation or Expo conversion PRs.
- Dec 17: "Do not ask for my approval again. Do not need me again. Get everything done." Run many
  workstreams in parallel and merge them.
- Dec 17 (evening): "Everything is okay. Everything can merge." All holds lifted, including the
  earlier Calendar hold (Dec 6 to Dec 9) and Tasks hold (Dec 6 to Dec 17). Surface only what
  truly needs him.
- Dec 17: before asking keep or drop on any stale branch, first check and report whether it holds
  useful work.
- Repository rules still apply: squash merges only, "CI required" must pass, all review threads
  resolved, no bypass.

## Tracking

- Linear workspace `nohmi` (team NOH) hit the free-plan issue limit on Dec 8. Since Dec 9, issue
  notes go in a Markdown file in the PR and the PR merges without new Linear issues. Linear is
  optional (PR 575).
- Specs live in `docs/specs/`, one file per feature, reviewed as a PR.

## Running work

- Dec 4: dev threads run locally through Remote Control on the MacBook Pro, in worktrees off the
  latest `personal-os`, so they get the terminal, CLI tools and environment variables.
- Dec 10: full test suites, builds and anything over about 10 minutes run on the MacBook. If it
  can't be reached within 2 minutes, run in the cloud and say so.
- The coordinator chat runs only in the cloud; it can be opened in the Mac desktop app.
- Workspace questions always go to that workspace's thread (Dec 5).
- Give honest, short ETAs; agentic work is usually faster than first estimates (Dec 14 and 16).

## CI

- PR jobs fit a 5-minute budget since PRs 579, 586 and 588 (Dec 15): merge lane, 8 balanced Node
  shards, CodeQL for Swift and Rust only on main and weekly. Wall-clock time is mostly GitHub's
  runner queue. GitHub Pro would double concurrency for $4 a month (Cooper's call, not taken).
  A self-hosted Mac Mini runner was rejected: fork PRs on a public repo could run code on the
  production host.
- Coverage floors: 95% statements, functions and lines; 94% branches. Cooper (Dec 15): keep the
  minimum high and write tests to close gaps.
- Browser acceptance runs on main for changes whose CI scope includes it. Focused web feature
  changes merged to main skip it; the daily full run covers both browser matrices later. See
  [delivery verification](../engineering/delivery-verification.md#main-and-background-checks).
  A PR runs it only with the `ci:full` label and a push after labeling.
- Mark a PR ready before pushing, or the push runs as draft (fast lane only).
- For failed source CI, rerun the whole source workflow or push a real catch-up commit; do not
  rerun only the failed source jobs. For a failed metadata gate that cleared on the same commit,
  rerun it with `gh run rerun <metadata-run-id> --failed`. Never an empty commit.
- The Mini samples Git main every 25 seconds when free and coalesces queued merges. Check the controller receipt for the deployed revision.
- Lessons from the Dec 18 red-main chain are in
  [docs/issues/dependabot-december-batch.md](../issues/dependabot-december-batch.md) and the CI
  issue files.

## Domain and host readiness

December 18 preflight for [F7](../issues/master-plan/06-product-completion.md#f7--security-and-recovery).

| Boundary | Verified | Still to prove |
| --- | --- | --- |
| Registrar | Namecheap saved Custom DNS. The .xyz registry returned the same two Cloudflare nameservers and the original registrar. No DS record was published. | Check public delegation independently of the registrar. |
| Operator | The workstation provisioned the free Cloudflare zone in the existing tunnel account. Both assigned servers answered from the workstation and Mini. The eight records and one redirect matched the intended configuration. | Verify activation, edge certificate and redirect after public delegation. |
| Mac Mini | SSH, production account access, operator tunnel lookup, isolated production containers and current public API readiness succeeded. The running launch service points to the installed controller. The entry point, controller and I/O module matched main at `c193d15b4`. | Check the next eligible main deployment against [continuous production](../../deploy/mac-mini/continuous.md). Reinstall only if an actual change requires it. |

**DNS only.** Namecheap remains the registrar for nohmi.xyz. Cloudflare assigned
`alla.ns.cloudflare.com` and `bryce.ns.cloudflare.com`. The previous BasicDNS configuration
had a temporary redirect to www, a www parking CNAME, five default forwarding MX records
and one SPF record. There were no email aliases. Preserve the path and query with the
temporary Cloudflare 302 rule. The proxied apex address is a placeholder for the edge
redirect. The default mail records do not establish a working inbox or forwarding service.

At the initial check the registry listed Cloudflare while the .xyz parent and recursive
resolvers still returned NXDOMAIN. Recheck parent delegation, public resolution and zone
status before relying on the new domain. Replace the parking CNAME and retire the redirect
when separately deploying the application. Verify mail routing before advertising any addresses.

Use the [existing tunnel runbook](../../deploy/mac-mini/README.md) and keep registrar access
on the operator side. The Mini needs only its runtime tunnel credential in the service.
Keep signing keys, registrar sessions, API tokens and device identifiers out of this repository.
Do not copy broad administrative credentials into the runtime.

The code for the cutover and its live steps are tracked in
[Move nohmi to nohmi.xyz](../issues/nohmi-xyz-domain.md). Before that cutover, inventory DNS and mail records, verify the chosen zone and
ingress, stage TLS, callbacks, OAuth redirects, App Links, associated domains, cookies,
MCP and webhook endpoints. Test externally and from the Mini. Keep existing origins
available through rollback verification. The nameserver change leaves the current
production origins and tunnel configuration intact.

## Apple

On December 18, the [Apple Developer team](https://developer.apple.com/account/resources/devices/list)
matched the configured team. The connected developer-enabled phone matched its registered
entry. App Store Connect showed 0.1.0 build 20 complete and testing, matching the installed
build. The main app and widget share `group.app.personal-os.mobile`. Associated Domains and
Push Notifications were enabled for the app. The production API had matching team, topic,
environment and configured APNs key material. No push was sent.

- The portal listed `app.personal-os.mobile` and [widgets](../../apps/mobile/targets/widgets/expo-target.config.js)
  (`app.personal-os.mobile.widgets`). It did not list the [App Intents target](../../apps/mobile/targets/intents/expo-target.config.js)
  (`app.personal-os.mobile.intents`). Before signing a build with this extension, provision
  that identifier on the same team with the mobile App Group and verify Keychain sharing.
- The local development identity matched the cached app and widget profiles. Both predated
  the phone registration and omitted this device. Refresh the development profiles for all
  three targets and check the signed device build. No duplicate phone registration is needed.
- The [checked-in configuration](../../apps/mobile/app.json) used build 13 at this check.
  Recheck the newest upload and choose a higher build number before archiving. Verify
  distribution signing separately from local development signing.
- Follow the [mobile release guide](../../apps/mobile/README.md#testflight). Inspect the signed
  archive, distribution eligibility and extension entitlements before upload. Verify
  widgets, Focus, Siri, Live Activity, APNs, lock-screen privacy and account switching
  on the actual device. Keep Mac signing separate.

## Production health

- A daily read-only check runs at 7:43 AM ET through the nohmi MCP and reports only changes.
- Repairs to production data are backed up first and verified, with rollback if they fail (Dec 14).
- Mac Mini storage (Dec 10 advice): add an external Thunderbolt NVMe for files and images, keep the
  internal SSD for the OS and database, and back up to a local drive plus off-site.
