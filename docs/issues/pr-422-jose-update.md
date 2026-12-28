# API JOSE update

Replace [PR #422 — JOSE update](https://github.com/coopersully/personal-os/pull/422) with a focused change against main. Markdown is the task record for this assignment.

- [x] Confirm the original head and main, inspect reviews and check for equivalent work. The original lockfile changed unrelated Babel and mobile dependencies.
- [x] Limit the API update to JOSE 6.3.0 and preserve MCP's independent 6.2.17 resolution.
- [x] Verify a frozen installation and the version loaded from the API.
- [x] Exercise Google Pub/Sub identity checks and retryable JWKS timeout handling with isolated fixtures.
- [x] Run focused tests, lint, formatting, verifier type checks and API build. Review the final diff.
- [x] Run the API-wide type check and PostgreSQL-backed Gmail push integration cases through the shared runner.
- [x] Trace the GitGuardian finding to its commit and check the current tree.
- [ ] Obtain security reviewer disposition of the historical test fixture as described below.
- [x] Verify the four-file diff and checks on [draft PR #563 — Upgrade API JOSE and cover signing key timeouts](https://github.com/coopersully/personal-os/pull/563) against main.
- [ ] Before merge, resolve any metadata blocker and complete review and frozen-candidate verification.

The [connector design](../implementation/specs/2026-08-06-notification-driven-connector-sync-design.md) requires authenticated push. The [implementation log](../product/implementation-log.md#2026-08-06--notification-driven-connector-convergence) separates provider rollout from local verification. Live provider behavior remains outside this change.

## Evidence

- `pnpm install --frozen-lockfile --ignore-scripts --prefer-offline --network-concurrency=2` passed with one replacement. The API resolved `jose/package.json` to 6.3.0. Only the API importer, JOSE package and snapshot differ from main in the lockfile.
- `node_modules/.bin/vitest run apps/api/src/connectors/google-pubsub-auth.test.ts --maxWorkers=1` passed 8/8. A separate local replay of a stalled response body returned `ERR_JOSE_GENERIC` on 6.2.8 and `ERR_JWKS_TIMEOUT` on 6.3.0. The API can now distinguish this retryable failure from rejected credentials.
- Biome check and format passed for the API manifest and test.
- The provider network contract passed.
- `tsc --noEmit` passed with the API configuration scoped to the verifier and test. `GOMAXPROCS=1 nice -n 15 pnpm --filter @personal-os/api build` and `node --check apps/api/dist/main.js` passed.
- On `35965fd1`, shared admission succeeded. `pnpm --filter @personal-os/api typecheck` passed. `node_modules/.bin/vitest run apps/api/src/app.integration.test.ts -t "Gmail push" --maxWorkers=1` passed both selected PostgreSQL tests, with 69 unrelated cases skipped. The route tests inject the verifier and cover durable coalescing, rejection and retry status handling.
- [CI required](https://github.com/coopersully/personal-os/actions/runs/48999856805/job/150713726739) failed live Work map validation on that head. This assignment uses Markdown. The metadata requirement remains in force.

## Security review

[GitGuardian’s PR comment](https://github.com/coopersully/personal-os/pull/563#issuecomment-7655732427) identifies incident 43121422, occurrence 323876538, as a generic high-entropy value at `apps/api/src/connectors/google-pubsub-auth.test.ts:12` in `788a7c8e`. Check run 150713688587 reported one finding across five commits on `35965fd1`.

The exact literal already appeared in the same test on main at `409f1dad`. The flagged commit moved it into a constant. Local decoding confirmed a test key identifier, empty claims and a nine-byte placeholder instead of an RSA signature. It cannot authenticate a request. The test exercises key lookup before signature verification. A tracked-tree search found zero exact matches on `39d4b438` and `35965fd1`. The current test constructs the same synthetic input from readable fields.

An authorized security reviewer should verify the occurrence in [GitGuardian](https://dashboard.gitguardian.com/workspace/534445/incidents/43121422?occurrence=323876538), record a false-positive disposition for this synthetic test fixture under the existing review process, and confirm the check result on the latest head. No credential rotation is indicated. No alert, policy or history was changed.
