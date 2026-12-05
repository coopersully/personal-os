import { planBaselineMigrations } from "./baseline-ledger.mjs";

const historical = { createdAt: 10, hash: "historical" };
const checkpoint = { createdAt: 20, hash: "checkpoint" };
const entries = [
  historical,
  { createdAt: 10, hash: "reconciled", reconciled: true as const },
  checkpoint,
];
const archive = { entries, reconciledOrder: [0, 2] };
const baseline = { createdAt: 21, hash: "baseline" };
const future = { createdAt: 25, hash: "incremental" };
const row = (entry: { createdAt: number; hash: string }) => ({
  created_at: String(entry.createdAt),
  hash: entry.hash,
});

describe("baseline ledger planning", () => {
  it("recognizes both exact archive shapes, regardless of historical duplicate timestamps", () => {
    expect(planBaselineMigrations(entries.map(row), archive, [baseline])).toEqual({
      appliedCount: 0,
      initialState: "adopted",
    });
    expect(planBaselineMigrations([row(historical), row(checkpoint)], archive, [baseline])).toEqual(
      { appliedCount: 0, initialState: "adopted" },
    );
  });

  it("rejects a truncated history and duplicate, unknown or altered historical tuples", () => {
    expect(() => planBaselineMigrations([row(historical)], archive, [baseline])).toThrow(
      /Incomplete archived migration history/,
    );
    for (const badEntry of [
      historical,
      { ...checkpoint, createdAt: 19 },
      { ...checkpoint, hash: "unknown" },
    ]) {
      expect(() =>
        planBaselineMigrations([row(historical), row(badEntry)], archive, [baseline]),
      ).toThrow(/Unrecognized archived migration history/);
    }
  });

  it("rejects permuted archival entries even when every tuple is present", () => {
    expect(() =>
      planBaselineMigrations([row(checkpoint), row(historical)], archive, [baseline]),
    ).toThrow(/Unrecognized archived migration history/);
  });

  it("recognizes later backward-compatible additions when rolling back to a baseline binary", () => {
    const rows = [...entries, baseline, future].map(row);
    expect(planBaselineMigrations(rows, archive, [baseline])).toEqual({
      appliedCount: 2,
      initialState: "applied",
    });
    expect(planBaselineMigrations(rows, archive, [baseline, future])).toEqual({
      appliedCount: 2,
      initialState: "applied",
    });
  });

  it("rejects a modified baseline or an out-of-order current migration", () => {
    expect(() =>
      planBaselineMigrations([row({ ...baseline, hash: "wrong" })], archive, [baseline]),
    ).toThrow(/active migration history/);
    expect(() =>
      planBaselineMigrations([row(future), row(baseline)], archive, [baseline, future]),
    ).toThrow(/archived migration history/);
    expect(() => planBaselineMigrations([], archive, [])).toThrow(/baseline migration is missing/);
  });
});
