export type LedgerEntry = { createdAt: number; hash: string; reconciled?: true };
export type DatabaseRow = { created_at: string; hash: string };

function matches(row: DatabaseRow, entry: LedgerEntry): boolean {
  return row.created_at === String(entry.createdAt) && row.hash === entry.hash;
}

function validateArchivedLedger(rows: DatabaseRow[], archive: LedgerEntry[]): void {
  const reconciled = archive.filter((entry) => !entry.reconciled);
  const expected = rows.length === archive.length ? archive : reconciled;
  const expectedEntries = new Set(expected.map((entry) => `${entry.createdAt}:${entry.hash}`));
  for (const row of rows) {
    if (!expectedEntries.delete(`${row.created_at}:${row.hash}`)) {
      throw new Error(
        "Unrecognized archived migration history. Finish the archived release first.",
      );
    }
  }
  if (expectedEntries.size) {
    throw new Error("Incomplete archived migration history. Finish the archived release first.");
  }
}

/** Validate the archived and current portions of the ledger before planning writes. */
export function planBaselineMigrations(
  rows: DatabaseRow[],
  archive: LedgerEntry[],
  migrations: LedgerEntry[],
): { appliedCount: number; initialState: "fresh" | "adopted" | "applied" } {
  const baseline = migrations[0];
  if (!baseline) throw new Error("The schema baseline migration is missing.");
  const boundary = rows.findIndex((row) => row.created_at === String(baseline.createdAt));
  const applied = boundary < 0 ? [] : rows.slice(boundary);
  const historical = boundary < 0 ? rows : rows.slice(0, boundary);
  if (historical.length) validateArchivedLedger(historical, archive);
  for (const [index, row] of applied.entries()) {
    const migration = migrations[index];
    const finalMigration = migrations.at(-1);
    // An older binary can use a database with additional, backward-compatible migrations.
    if (!migration && finalMigration && Number(row.created_at) > finalMigration.createdAt) continue;
    if (!migration || !matches(row, migration)) {
      throw new Error("The active migration history does not match the current release.");
    }
  }
  return {
    appliedCount: applied.length,
    initialState: applied.length ? "applied" : historical.length ? "adopted" : "fresh",
  };
}
