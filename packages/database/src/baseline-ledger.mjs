function matches(row, entry) {
  return row.created_at === String(entry.createdAt) && row.hash === entry.hash;
}

function validateArchivedLedger(rows, archive) {
  const expected =
    rows.length === archive.entries.length
      ? archive.entries
      : archive.reconciledOrder.map((index) => archive.entries[index]);
  if (rows.length !== expected.length) {
    throw new Error("Incomplete archived migration history. Finish the archived release first.");
  }
  if (
    rows.some((row, index) => {
      const entry = expected[index];
      return !entry || !matches(row, entry);
    })
  ) {
    throw new Error("Unrecognized archived migration history. Finish the archived release first.");
  }
}

/** Validate the archived and current portions of the ledger before planning writes. */
export function planBaselineMigrations(rows, archive, migrations) {
  const baseline = migrations[0];
  if (!baseline) throw new Error("The schema baseline migration is missing.");
  const boundary = rows.findIndex((row) => row.created_at === String(baseline.createdAt));
  const applied = boundary < 0 ? [] : rows.slice(boundary);
  const historical = boundary < 0 ? rows : rows.slice(0, boundary);
  if (historical.length) validateArchivedLedger(historical, archive);
  // Before main added calendar, projects and rituals, the published waitlist
  // branch could already have applied a prefix of the identical four SQL files.
  // Preserve those receipts in place. Validate every hash and timestamp, then
  // append only the missing files in main order, even on subsequent restarts.
  const waitlistTimes = [1796696652112, 1796696652138, 1796696848486, 1796697466190];
  let count = 0;
  while (
    count < waitlistTimes.length &&
    applied[16 + count]?.created_at === String(waitlistTimes[count])
  )
    count++;
  const order = migrations.map((_, i) => i);
  if (count) {
    // The canonical waitlist files are appended after main's migrations in the current
    // journal; locate them by the identical SQL hash so later renumbering cannot break this.
    const start = migrations.findIndex(({ hash }) => hash === applied[16]?.hash);
    if (start < 0)
      throw new Error("The active migration history does not match the current release.");
    if (start < 16 || migrations.length < start + waitlistTimes.length)
      throw new Error("Missing canonical waitlist migration history.");
    const prior = order.splice(start, count);
    order.splice(16, 0, ...prior);
  }
  for (const [index, row] of applied.entries()) {
    const migration = migrations[order[index]];
    const finalMigration = migrations.at(-1);
    // An older binary can use a database with additional, backward-compatible migrations.
    if (!migration && finalMigration && Number(row.created_at) > finalMigration.createdAt) continue;
    const expected =
      index >= 16 && index < 16 + count
        ? { ...migration, createdAt: waitlistTimes[index - 16] }
        : migration;
    if (!expected || !matches(row, expected)) {
      throw new Error("The active migration history does not match the current release.");
    }
  }
  return {
    ...(count ? { order } : {}),
    appliedCount: applied.length,
    initialState: applied.length ? "applied" : historical.length ? "adopted" : "fresh",
  };
}
