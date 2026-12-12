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
