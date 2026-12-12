# API JOSE update

Replace [PR #422 — JOSE update](https://github.com/coopersully/personal-os/pull/422) with a focused change against main. Markdown is the task record for this assignment.

- [x] Confirm the original head and main, inspect reviews and check for equivalent work. The original lockfile changed unrelated Babel and mobile dependencies.
- [x] Limit the API update to JOSE 6.3.0 and preserve MCP's independent 6.2.17 resolution.
- [x] Verify a frozen installation and the version loaded from the API.
- [x] Exercise Google Pub/Sub identity checks and retryable JWKS timeout handling with isolated fixtures.
- [ ] Run focused tests, lint, formatting, API type checks and build. Review the final diff.
- [x] Verify the four-file diff and checks on [draft PR #563 — Upgrade API JOSE and cover signing key timeouts](https://github.com/coopersully/personal-os/pull/563) against main.
- [ ] Before merge, resolve any metadata blocker and complete review and frozen-candidate verification.

The [connector design](../implementation/specs/2026-08-06-notification-driven-connector-sync-design.md) requires authenticated push. The [implementation log](../product/implementation-log.md#2026-08-06--notification-driven-connector-convergence) separates provider rollout from local verification. Live provider behavior remains outside this change.

## Evidence

- `pnpm install --frozen-lockfile --ignore-scripts --prefer-offline --network-concurrency=2` passed with one replacement. The API resolved `jose/package.json` to 6.3.0. Only the API importer, JOSE package and snapshot differ from main in the lockfile.
- `node_modules/.bin/vitest run apps/api/src/google-pubsub-auth.test.ts --maxWorkers=1` passed 8/8. A separate local replay of a stalled response body returned `ERR_JOSE_GENERIC` on 6.2.8 and `ERR_JWKS_TIMEOUT` on 6.3.0. The API can now distinguish this retryable failure from rejected credentials.
- Biome check and format passed for the API manifest and test.
- The provider network contract passed. GitGuardian flagged the relocated synthetic JWT fixture on the initial draft. The test now constructs it from readable dummy fields. It contains no credentials.
- The Work map uses this document. A metadata gate requiring an issue link may block merge.
