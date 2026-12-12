# Active cards

[PR #345 — Active cards](https://github.com/coopersully/personal-os/pull/345) targets main. This checklist tracks this assignment in Markdown.

- [x] Reconcile the PR with main, keeping the current native identity, ritual and Finance contracts.
- [ ] Prove fresh, main and published preview upgrades preserve flags, defaults and Finance data. Reject unknown history. Check journal, schema and release packaging.
- [ ] Apply existing shared Project permissions to creation, edits, reassignment, revocation and delivery. Exercise two accounts.
- [ ] Verify settings persistence, item overrides, ritual replay, grouping, audio, fallback, return and acknowledged completion. Keep Focus disabled.
- [ ] Review the integrated diff, test errors, run focused checks and record limits.
- [ ] Publish in place, check ancestry, state and checks, and record outstanding release gates.

Sources include [desktop behavior](../design/pages/desktop-background.md), [settings](../design/pages/settings.md), [master design](../product/master-design.md) and [migration policy](../engineering/database-migrations.md). Recheck migration ordering against main before integration. Database and API must precede desktop rollout.

## Preview upgrades and release order

1. Fetch full Git history for the immutable [card preview](https://github.com/coopersully/personal-os/tree/b8a060eb530081b320ece1d8a70778a13b7dec86/packages/database/migrations) and [archive](https://github.com/coopersully/personal-os/tree/f567b7b378a5c3d3d2080fd06ab3b379e5ac54d8/packages/database/migrations). Fresh databases and current main use only normal migrations.
2. For an old card preview, stop writers and rehearse on an isolated PostgreSQL 17 restore with a verified backup. Set `ACTIVE_CARD_PREVIEW_DATABASE_URL` only for the restored copy. Run `pnpm exec tsx packages/database/scripts/finish-active-card-preview.ts` from the checkout. It validates the projected complete ledger before appending missing archived SQL under the migration lock. Unknown or partial histories outside the supported sequences must stop for investigation. Never edit receipts.
3. Apply normal migrations on that copy twice. Compare item flags, independent and legacy defaults, revisions, Finance branding and original ledger rows. Keep the original intact until comparison and recovery checks pass. A preview with extra receipts cannot roll back to a binary that rejects them. Retain the original snapshot and matching preview binary for recovery.
4. Main at `409f1dad` ends at 0186. Apply 0187 and 0188 together before API and desktop release. If another branch lands first, reconcile the shared journal, SQL and snapshot chain against the new base before merging. Preserve published identities and re-run all ledger cases. Never assume another branch’s 0187 is interchangeable.
5. Confirm the API supports recipient-filtered fallback reads before updating desktop clients. [Shared Project permissions](../specs/friends-and-shared-projects.md) allow editing the item. Only its assignee receives shared due alerts. Reassignment and revocation take effect on refresh. A disconnected device may still hold a previously scheduled notification.
