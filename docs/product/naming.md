# nohmi naming contract

- Status: Accepted target contract; repository-wide migration pending
- Last reconciled: 2026-12-04

## Names

The internal application name is **Personal OS**. The repository, package, and infrastructure
identifier is `personal-os`. Use `PersonalOs` / `personalOs` for implementation types, functions,
and components, and `PERSONAL_OS` for constants and environment variables. The user-facing product
name is `nohmi`, always lowercase, including at the start of a sentence. This includes the signed-in
application as well as public pages; Personal OS is not an alternative name shown inside the app.

Former product names are not compatibility identifiers in the target. They must not remain in
current prose, paths, package or skill names, protocol and resource identifiers, metadata, headers,
metrics, logs, infrastructure, domains, fixtures, examples, tests, or generated artifacts.

Use `personal-os` for implementation-owned identifiers such as the repository, package scope,
environment variables, database and runtime names, deployment resources, internal labels, and
service diagnostics. Use `nohmi` for anything a person or agent host sees as the product, including
application copy, public endpoints, MCP server identity and resource namespaces, published skills,
product documentation, and support language. Engineering prose may use Personal OS to describe the
implementation. Product descriptions in engineering documents still call the product nohmi.

## Current application audit

The October 26 source cleanup aligns implementation types, the API client, MCP composition and
catalog, web brand components, native Swift package/widget targets and Rust bridge symbols with
Personal OS. Developer diagnostics, transient workspace-search events, setup query-cache keys and
desktop build environment variables use the internal identity. Finance CSV exports and remaining
product copy use nohmi. The setup artifact advances to v0.3.0 for the new names and setup surface.
Desktop display names, PWA metadata, public
pages, notifications, and published installer filenames retain the user-facing brand.

Existing state and external contracts still require a coordinated migration. This source cleanup
does not claim the repository-wide migration below is complete. In particular:

- The source cutover pairs `get_nohmi_context` and `get_nohmi_setup` with the `nohmi://`
  resource namespace and the versioned `nohmi-setup` v0.3.0 artifact. Roll MCP and the web/API
  setup handoff together. Reinstall the skill and refresh discovery in registered hosts, then
  verify orientation, setup, resource reads and scoped access before declaring the cutover live.
  Restore the previous MCP and setup builds together if host verification fails.
- The desktop app migrates its saved fingerprint keys and values on startup. It writes the
  notification ledger under both keys during the rollback window and reads the previous key first
  so a rollback can record dismissals and clear that history on logout. The first widget cache
  read moves an existing snapshot to the Personal OS filename under the shared lock.
  Logout and session revocation remove both filenames. New notification categories use the
  Personal OS namespace. At launch the app retains older categories only when pending or delivered
  notifications still reference them. The compatibility lock and stable notification request IDs
  preserve coordination across releases. An authenticated encrypted ritual file moves to its
  Personal OS address after the existing Keychain key is available there. The move preserves the
  original ciphertext and can resume after interrupted key installation or retirement. The old
  key is retired once the moved file is readable and no older unreadable copy needs it. A later
  signed release reads both addresses. If an earlier build created a second record, the app
  pauses sync and lets the user export pending changes and history from both records locally
  or explicitly discard the saved copies.
- Finance playbook IDs and Texting provenance values are serialized domain values, distinct from
  implementation constant/type names. Gmail renewals and matching authenticated notifications
  populate the new Personal OS digest.
  The previous digest remains authoritative during rollback. Before removing it, verify the Mac
  deployment, confirm all live Gmail subscriptions have the new digest, and retire pre-transition
  rollback images. New calendar overflow attachments use the internal Personal OS MIME type.
- The Mac Mini serves the versioned nohmi setup artifact from the shared release manifest. The
  production API and local worktrees use its defaults. An explicit custom source must identify
  its advertised immutable revision.
- The desktop app and bundled widgets register and emit `nohmi://` together. Verify open and join
  actions after installing the signed bundle. The retired cloud deployment workflow and its operational bindings have been removed. Live DNS
  and Mac runtime changes still require production evidence. New local release images use
  `personal-os-local/{api,mcp,web}`. The controller still reclaims unneeded older
  release tags while preserving the current release, rollback images, and containers' images.
- The desktop release workflow consumes standardized signing secrets and keychain configuration.
  Keep the previous GitHub bindings available until a signed release from the updated workflow
  passes so retries of earlier runs can still sign.
- Historical migrations, plans, release metadata and legacy recovery values remain evidence of
  existing state. They must not be rewritten to imply that a runtime cutover has already happened.

New implementation identifiers follow the internal name; new product copy follows nohmi. Do not
copy an existing compatibility identifier into a new surface.

## Migration rule

The first-release candidate implements the source and release changes above. It retains the
upgrade readers and migration history needed to preserve user state. Removing those remaining
values is a coordinated hard cutover.

The implementation migration must inventory and replace every occurrence while preserving data and
external reachability through a bounded deployment transition. DNS, certificates, OAuth and webhook
callbacks, MCP clients, monitoring, secrets and parameters, runtime labels, published skills, and
production rollback must move together where their contracts depend on one another.

Production acceptance requires verifying the deployed Mac Mini revision, a signed desktop
upgrade, and discovery in a registered MCP host. Validate those paths before retiring the
remaining upgrade readers and rollback identifiers.

Before the cutover, change review rejects newly invented former-name identifiers and treats an
unchanged deployed compatibility value moved during a documentation or skill rename as current
implementation evidence, not target vocabulary. This transitional rule is not an allowlist for the
completed migration: the final gate below still requires literal zero occurrences.

## Completion gate

The migration is complete only when:

- a case-insensitive repository scan finds no former-name occurrence in tracked or generated files;
- current application, API, MCP, connector, deployment, monitoring, and local-runtime checks pass;
- public endpoints, callbacks, certificates, registered clients, and published agent artifacts use
  the correct current name;
- production evidence shows the new identifiers are healthy and old endpoints are retired; and
- the implementation log records the cutover and recovery evidence without retaining a former name
  as a tracked compatibility value.
