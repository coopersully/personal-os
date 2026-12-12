import { previewFinanceCsv } from "./csv.js";

function preview(value: string, zone?: string) {
  return previewFinanceCsv(
    "venmo",
    `Date,Type,Amount (total),ID\n${value},Standard Transfer,-20,`,
    "USD",
    zone,
  );
}

describe("CSV posting dates", () => {
  it.each([
    "2026-11-30",
    "11/30/26 11:59 PM",
    "2026-11-30T00:01",
    "2026-12-01T04:59:59.999Z",
    "12/1/26 5:59+0100",
    "2026-12-01 05:59:00 +01:00",
    "2026-11-30T23:59:00-05:00",
  ])("assigns %s the same anonymous identity and bounds", (value) => {
    expect(preview(value, "America/New_York")).toEqual(preview("2026-11-30"));
  });
  it.each([
    ["2026-12-01T05:00Z", "America/New_York", "2026-12-01"],
    ["2026-07-01T04:00:00Z", "America/New_York", "2026-07-01"],
    ["2026-01-01T23:30-0500", "Asia/Tokyo", "2026-01-02"],
    ["2026-01-01T03:00Z", "America/New_York", "2025-12-31"],
  ])("uses the applicable owner offset for %s in %s", (stamp, zone, day) => {
    expect(preview(stamp, zone)).toMatchObject({ from: day, to: day, rows: [{ date: day }] });
  });
  it("rejects impossible source days and offsets and never falls back to the device timezone", () => {
    expect(preview("2026-12-01T04:59Z", "Unknown/Zone")).toMatchObject({
      problem: expect.stringMatching(/timezone/),
    });
    expect(preview("2026-12-01T04:59Z")).toMatchObject({
      problem: expect.stringMatching(/timezone/),
    });
    for (const date of ["2026-02-29T18:00Z", "2026-12-01T02:00+24:00", "2026-12-01T02:00+0660"])
      expect(preview(date, "UTC")).toHaveProperty("problem");
  });
});
