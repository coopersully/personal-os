# Plaid sync

[PR #455 — Plaid sync](https://github.com/coopersully/personal-os/pull/455) targets main.
This checklist owns tracking under Cooper’s Markdown exception. Sources include the draft Work map,
the December 12 audit, [external boundary](../engineering/external-boundary-reliability.md#plaid-transaction-webhooks-and-sync-on-open)
and [connector contract](../engineering/connector-reliability.md).

- [x] Reconcile main through 409f1dad. Preserve its migration ledger and append the draft SQL at 0187.
- [ ] Verify exact signed bytes, malformed and oversized bodies, retryable failures and ignored notifications.
- [ ] Prove webhook handoff across settlement, duplicate delivery, lease expiry, repair and provider failure.
- [ ] Verify registration for new and existing Items, ordinary cursor sync and the six-hour fallback.
- [ ] Verify stale owner-only opens, retry, foreground behavior and a single refresh through quick remounts.
- [ ] Test fresh PostgreSQL and upgrade from 0186, preserving existing Items.
- [ ] Review the integrated diff and run focused checks, formatting, lint, types and builds.
- [ ] Refine the existing draft, verify its remote state and record any blockers.

## Dependencies and remaining evidence

Main through 0186 must precede this migration. Recheck concurrent 0187 candidates against actual
main before integration. Do not change applied history. The draft CI reported a missing
`sync_requested_at` column. Real delivery, network routing and device behavior require separate
evidence. No live financial actions or deployment are authorized.

## Candidate evidence

- [x] AC-01, AC-02 and CS-01–06. Reviewed the integrated Finances, API, connector,
  deployment and client diff. App-open is an owner interaction. Agents retain
  `sync_finance_accounts`. No new grant or provider refresh.
- [x] CS-07–16. Lock matching Items in stable order, consume request markers at claim,
  recheck ordinary due work and retain late markers through settlement. Verify bounded bytes
  before JSON decoding and carry refresh deadlines across mounts.
- [x] Replayed the quick reopen and byte probes. One request and one refresh after a
  ten-second remount, and `efbbbf7b7d` retained exactly. The previous outcomes were zero
  refreshes and `7b7d`.
- [x] Single-worker Vitest for the open-sync controller and workspace operation inventory
  passed 21/21. Changed-file Biome passed for 38 files. Import boundaries, provider network,
  the production Plaid configuration test (1/1) and the local Work map validator passed.
- [ ] AC-03–08. PostgreSQL and broader checks await shared verification capacity.
  Independent review, frozen-candidate checks and protected approvals remain outstanding.
  A release owner must confirm delivery, registration and sync after authorized rollout.
