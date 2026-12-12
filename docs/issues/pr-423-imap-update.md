# IMAP update

[PR #423 — IMAP update](https://github.com/coopersully/personal-os/pull/423) requests imapflow 2.12.2. The [original build](https://github.com/coopersully/personal-os/actions/runs/48431992819/job/148761644885) failed on attachment and date types. The replacement is [PR #566 — Upgrade imapflow and handle malformed mail dates](https://github.com/coopersully/personal-os/pull/566).

## Acceptance checklist

- [x] Check main and competing work. Keep the Dependabot branch unchanged.
- [x] Preserve unrelated resolutions and inspect package scripts.
- [x] Compile against 2.12.2 without relaxing strict optional properties.
- [x] Reproduce malformed dates and verify valid dates for messages and threads, including overflow and missing dates.
- [x] Test mocked iCloud and generic IMAP, lint, format, type check and build.
- [x] Review and publish a draft from `cooper/pr-audit-423` to `main`. Confirmed the five-file diff and initial head `1f8fa860`. The [draft run at `b8368193`](https://github.com/coopersully/personal-os/actions/runs/48999027175) passed Node build but skipped full source verification, so required CI failed.
- [x] Replay mixed malformed and valid MIME dates twice and verify message IDs, bodies and thread and message timestamps.
- [ ] Before merge, obtain complete verification and resolve outstanding checks.

## Decisions and evidence

Use the library's fetch result type. Retain the MIME, envelope, internal date precedence for sync, skipping invalid values. Search still uses only the internal date. Fall back to the Unix epoch when none is usable.

- The offline resolver lacked metadata for libmime 5.6.5. Reused the original integrity-pinned IMAP entries on main's lockfile. All 1,895 common package records and 1,914 common snapshots were byte-identical. Only imapflow and its required subtree changed.
- `pnpm install --frozen-lockfile --offline --ignore-scripts --config.optimistic-repeat-install=false` passed. Installed lockfile matched. The Node 20+ package ships built code and declarations. Its prepare hook invokes a build script absent from the tarball. No install hooks were run locally.
- Before the fix, strict compilation failed at three assignments and four regression cases failed. Afterward, `tsc -p packages/connectors --noEmit` passed against installed 2.12.2. `vitest run packages/connectors/src/icloud.test.ts packages/connectors/src/imap.test.ts --maxWorkers=1` passed 59/59.
- Biome check passed on both TypeScript files and the manifest. `node scripts/check-provider-network-contract.mjs` passed. The API build passed with `GOMAXPROCS=1 ../../node_modules/.bin/tsup` from the API package.

### Malformed MIME dates

Mailparser supplies the current time for an unreadable Date header. The mixed-batch test failed before the fix because three messages appeared newly received. Sync now reads the unfolded Date header before trying the envelope date, internal date and epoch. Two synthetic syncs returned the same four messages, including a valid folded date after the malformed headers.

The single-worker Vitest command above passed 60/60 after this change. Connector TypeScript and Biome checks on both changed source files passed. The earlier API build predates this follow-up.

## Dependencies and risks

Full workspace checks, PostgreSQL integration and `pnpm verify` remain pending due to shared host contention. No UI changed. Follow [connector reliability](../engineering/connector-reliability.md#generic-imap-boundary). Local doubles cannot establish live TLS, authentication, IDLE or provider behavior. The [Markdown tracking change in PR #575](https://github.com/coopersully/personal-os/pull/575) is pending. The full source verification gate also remains outstanding.
