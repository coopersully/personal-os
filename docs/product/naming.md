# nohmi naming contract

- Status: Accepted target contract; repository-wide migration pending
- Last reconciled: 2026-12-04

## Names

The internal application name is **Personal OS**. The repository, package, and infrastructure
identifier is `personal-os`. Use `PersonalOs` / `personalOs` for implementation types, functions,
and components, and `PERSONAL_OS` for constants and environment variables. The user-facing product
name is `nohmi`, always lowercase, including at the start of a sentence. This includes the signed-in
application as well as public pages; Personal OS is not an alternative name shown inside the app.

The workspaces that are iPhone apps of their own are **noMail**, **noTasks**, **noCalendar**,
**noFinances** and **noNotes**, spelled this way everywhere, also at the start of a sentence. Use these
names only for those apps, under their icons, on their notifications and where nohmi points to them. Inside
nohmi, on the Mac and on the web the workspaces stay Mail, Tasks, Calendar, Finances and Notes.
`packages/domain/src/workspace-apps.ts` holds the names. Identifiers use the workspace:
`app.personal-os.mail`, `personal-os-mail://`.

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
- Desktop upgrades adopt a single matching saved preference from the app's private domain.
  New notification requests and ledger keys use the Personal OS namespace. For an existing OS
  notification, its digest identifies the same item across versions without reissuing it. A prior
  widget extension uses a separate cache and Keychain slot and cannot clear a replacement sign-in.
  The current app copies and verifies the saved session before removing its previous Keychain slot.
  It refreshes the widget cache through an authenticated snapshot, retaining the old cache until
  refresh or sign-out. Direct upgrades recognize the previous hosted connection by its verified
  fingerprint and leave custom connections as configured.
- The encrypted ritual store discovers a previous address by the exact identity digest in its
  private files and Keychain service. The authenticated encrypted file moves after the current
  address can read the existing key. The same ciphertext and recovery copies remain usable after
  an interrupted move. If an earlier build wrote a second record, nohmi pauses sync and lets the
  user export readable pending changes and history or explicitly discard the preserved records.
- Finance playbook IDs and Texting provenance values are serialized domain values, distinct from
  implementation names. Gmail renewals write the Personal OS mailbox digest. Before deploying
  the current-digest-only receiver, verify every active or renewing Gmail subscription has a
  current digest and that the supported rollback release can read current-only subscriptions.
  Keep existing subscription rows and migration history. New calendar overflow attachments use
  the internal Personal OS MIME type.
- The Mac Mini serves the versioned nohmi setup artifact from the shared release manifest. The
  authenticated MCP connection exposes setup independently of the optional website reference.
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
