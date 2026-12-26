---
name: personal-os-database
description: Safely evolve nohmi PostgreSQL storage with Drizzle. Use when modifying the tables in `packages/database/src/schema/`, adding SQL migrations, changing repositories or persistence models, or reviewing migration safety.
---

# personal-os database

Apply the repository [tracking lifecycle](../../../docs/engineering/work-context.md#mandatory-tracking-lifecycle)
to assigned durable work; pure read-only use of this skill creates no tracking work.

Follow `docs/engineering/database-migrations.md`. The Drizzle schema,
generated SQL, and migration journal must describe the same release transition.

## Make a safe change

1. Model the invariant in `packages/domain` when it is shared beyond storage.
2. Update the owning file in `packages/database/src/schema/` (`schema.ts` only lists them) and create one atomic migration for
   the independently deployable integrity change.
3. Review generated SQL for locking, casts, defaults, foreign-key order,
   indexes, and preservation of existing values.
4. Add repository/service behavior and tests against a database initialized by
   the repository migrations.
5. Run focused tests during iteration; obtain scope-complete frozen-candidate verification before merge
   under `docs/engineering/delivery-verification.md`, reusing valid evidence.

## Preserve migration history

- A migration may be rewritten only in a private, disposable worktree.
- Once shared, in a PR, or applied outside that worktree, it is immutable.
  Correct it with a new migration; never edit, delete, reorder, or renumber it
  or its journal entry.
- Coordinate migration-number and journal conflicts with the Integration owner.
- Keep schema and migration changes in the same pull request.

## Roll out live-data changes deliberately

Use expand–migrate–contract for incompatible data changes. Add compatible
schema/read paths first; run large backfills as resumable, observable jobs; and
enforce constraints or remove obsolete fields only after callers converge. Do
not put an unbounded backfill in a deploy-time migration. Treat restore as an
incident operation, not a normal rollback path.

## Preserve User Knowledge integrity

Before changing profiles, goals, motives, memory, semantic indexes, or cross-workspace context, read
`docs/product/user-knowledge.md` and `docs/architecture/0005-user-knowledge.md`. Keep typed records,
immutable revisions, provenance, scope, sensitivity, promotion state, and policy in PostgreSQL;
full-text and vector representations are rebuildable indexes, not sources of truth.
