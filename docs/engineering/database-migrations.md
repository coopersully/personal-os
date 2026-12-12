# Database migration policy

Database migrations are production history. The database schema in
`packages/database/src/schema.ts`, the generated SQL in
`packages/database/migrations`, and the migration journal must describe the
same release transition.

## Scope migrations by change, not by entity

Use one migration for one atomic, independently deployable database change. A
migration may span several tables when a foreign key, constraint, index, or
backfill makes those tables one integrity boundary. Do not create a migration
per entity by rote, and do not bundle unrelated product work into a large
"feature migration." The question is whether the schema can safely be deployed
and reasoned about as one change.

For example, a merchant table, its aliases, and the transaction foreign key may
belong together. An unrelated profile preference or a later reporting index
should be its own migration, even when it is part of the same product area.

## Immutability and branch workflow

While a migration exists only in a private, disposable worktree, its author may
squash or rewrite the branch-local chain into a final coherent migration. Once
it is pushed to a shared branch, included in a pull request, or applied to any
shared, preview, staging, or production database, it is immutable. Add a new
migration for every correction; never edit, delete, reorder, or renumber an
applied/published migration or its journal entry.

### PostgreSQL 17 schema baseline

Cooper approved the naming-cutover archive on December 4, 2026. The database
maintainers own this one-time archive of the original migration directory through
[release `f567b7b3`](https://github.com/coopersully/personal-os/tree/f567b7b378a5c3d3d2080fd06ab3b379e5ac54d8/packages/database/migrations).
The commit preserves the SQL, hashes, snapshots and original journal ordering.
Tests for migrations in that release read the exact committed files. The exception
covers only that archive and ends when the verified baseline is deployed.
New active migrations follow the append-only rule.

The new baseline contains the public schema built by that history on PostgreSQL 17.
It runs only on a database with an empty public schema and no migration rows.
The complete 175-entry archived ledger and the documented 171-entry production
ledger both qualify for adoption in their exact recorded order. The four absent
entries in production represent reconciled parallel task and Finance changes. A
historical task repair recorded its reconciliation after later migrations. Active source keeps the historical
hashes and timestamps so startup can validate either form before appending a
baseline receipt. Existing history and application rows are preserved. An
unrecognized or incomplete history fails closed. Finish the archived release in
an isolated rehearsal before moving that database to the current release.

The baseline receipt uses the first timestamp after the terminal archived
migration. The previous deployed API can read the database during rollback
because the receipt adds no application tables or columns to an adopted database.
Keep the normal single migration-capable writer and use the controller's
encrypted pre-switch backup. Concurrent baseline startup in a disposable
database is covered by an advisory transaction lock.

Feature branches resolve numbering while catching up with `main`. The migration
journal is integration-owned, so coordinate conflicts rather than independently
rewriting its history.

## Safe rollout shape

Prefer expand–migrate–contract for a change that touches live data:

1. **Expand:** add nullable columns, new tables, indexes, or compatible reads.
2. **Migrate:** deploy code that dual-reads/writes when needed and run a
   resumable, observable data backfill outside the schema migration for large
   tables.
3. **Contract:** after the data and callers have converged, enforce constraints
   or remove obsolete fields in a later release.

Keep a migration transaction short. Do not put a long-running or unbounded data
backfill in a deploy-time migration; it can hold locks and prevent recovery.
Use an operational job with progress and retry semantics instead. If an index
must be built concurrently, use the deployment procedure required by PostgreSQL
rather than assuming it can run inside Drizzle's transactional migration runner.

## Required checks

- Update the Drizzle schema and migration together in the same pull request.
- Review generated SQL for locks, defaults, data casts, foreign-key order, and
  preservation of existing values.
- Exercise migrations against a fresh database in an integration test; add a
  targeted data-preservation test whenever a migration transforms existing rows.
- Keep deployment backward compatible until all migration-capable instances have
  completed. Run only one migration-capable API instance during a breaking
  rollout, take the required backup, and treat database restoration as an
  incident operation.

This policy applies to every domain. A product-specific architecture decision
may explain a particular migration's invariants, but it does not override the
append-only history rule.
