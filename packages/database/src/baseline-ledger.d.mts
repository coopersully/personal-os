export type LedgerEntry = { createdAt: number; hash: string; reconciled?: true };
export type DatabaseRow = { created_at: string; hash: string };

export type MigrationArchive = {
  entries: LedgerEntry[];
  reconciledOrder: number[];
};

export function planBaselineMigrations(
  rows: DatabaseRow[],
  archive: MigrationArchive,
  migrations: LedgerEntry[],
): { order?: number[]; appliedCount: number; initialState: "fresh" | "adopted" | "applied" };
