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
    const calendar = preview("2026-11-30");
    if ("problem" in calendar) throw new Error(calendar.problem);
    const actual = preview(value, "America/New_York");
    // Compare owner-local posting facts separately from imported evidence.
    expect(actual).toMatchObject({
      ...calendar,
      rows: calendar.rows.map(({ legacy: _legacy, ...row }) => row),
    });
    const printed =
      value.startsWith("2026-12-01") || value.startsWith("12/1/26") ? "2026-12-01" : "2026-11-30";
    expect(actual).toMatchObject({
      rows: [
        {
          legacy: {
            sourceDate: printed,
            legacyExternalId: `${printed}:Imported transaction:-20:0`,
          },
        },
      ],
    });
  });
  it.each([
    ["2026-12-01T05:00Z", "America/New_York", "2026-12-01"],
    ["2026-07-01T04:00:00Z", "America/New_York", "2026-07-01"],
    ["2026-01-01T23:30-0500", "Asia/Tokyo", "2026-01-02"],
    ["2026-01-01T03:00Z", "America/New_York", "2025-12-31"],
  ])("uses the applicable owner offset for %s in %s", (stamp, zone, day) => {
    expect(preview(stamp, zone)).toMatchObject({ from: day, to: day, rows: [{ date: day }] });
  });
  it("retains the precise instant when an ID also appears with only a date", () => {
    const statement = (...dates: string[]) =>
      previewFinanceCsv(
        "zelle",
        ["Date,Name,Amount,Transaction ID", ...dates.map((date) => `${date},Cloud,20,ref`)].join(
          "\n",
        ),
        "USD",
        "America/New_York",
      );
    const date = "2026-11-30",
      stamp = "2026-12-01T04:59:59.125Z";
    for (const rows of [
      [date, stamp],
      [stamp, date],
      [stamp, "2026-11-30T23:59:59.125-0500"],
    ]) {
      expect(statement(...rows)).toMatchObject({
        from: date,
        to: date,
        duplicates: 1,
        rows: [{ date, timestamp: { sourceDate: "2026-12-01", instant: stamp } }],
      });
    }
    expect(statement(stamp, date, stamp.replace(".125", ".126"))).toMatchObject({
      problem: expect.stringMatching(/transaction ID/),
    });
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

describe("CSV source identity", () => {
  const parse = (...rows: string[]) => {
    const result = previewFinanceCsv(
      "venmo",
      ["Date,Type,Amount (total),Name,Note,ID", ...rows.map((row) => "2026-11-30," + row)].join(
        "\n",
      ),
      "USD",
    );
    if ("problem" in result) throw new Error(result.problem);
    return result.rows;
  };
  it("assigns anonymous ordinals by debit or credit independently of row order and stable IDs", () => {
    const debit = "Standard Transfer,-20,Bank,,";
    const credit = "Standard Transfer,20,Bank,,";
    const [a, b] = parse(debit, credit);
    expect(a?.externalId).not.toBe(b?.externalId);
    expect(parse(credit, debit).map((row) => row.externalId)).toEqual([
      b?.externalId,
      a?.externalId,
    ]);
    expect(parse(credit)[0]?.externalId).toBe(b?.externalId);
    expect(parse(debit + "known", debit)[1]?.externalId).toBe(a?.externalId);
  });
  it("keeps the same identity across note edits while preserving repeated purchases", () => {
    const [first, second] = parse("Payment,-20,Shop,Lunch,", "Payment,-20,Shop,Work lunch,");
    expect(first?.externalId).not.toBe(second?.externalId);
    expect(parse("Payment,-20,Shop,Edited,")[0]?.externalId).toBe(first?.externalId);
  });
});

it("reads a Venmo statement the way Venmo writes it", () => {
  const statement = previewFinanceCsv(
    "venmo",
    [
      "Account Statement - (@sample) ,,,,,,,,,,",
      "Account Activity,,,,,,,,,,",
      ",ID,Datetime,Type,Status,Note,From,To,Amount (total),Beginning Balance,Ending Balance",
      ",,,,,,,,,$12.50,",
      ',1001,2026-11-03T18:00:31,Payment,Complete,"Dinner, drinks",Sam,Alex,- $25.00,,',
      ',1002,2026-11-04T09:15:00,Payment,Complete,Rent,Alex,Sam,"+ $1,000.00",,',
      ",1003,2026-11-05T10:00:00,Standard Transfer,Issued,,,,- $900.00,,",
      ',,,,,,,,,,"$87.50"',
    ].join("\n"),
    "USD",
  );
  expect(statement).toMatchObject({
    from: "2026-11-03",
    to: "2026-11-05",
    identified: true,
    unsupported: 0,
    rows: [
      { externalId: "1001", amount: 25, direction: "expense", merchant: "Alex" },
      { externalId: "1002", amount: 1000, direction: "income", merchant: "Alex" },
      { externalId: "1003", amount: 900, direction: "transfer", providerDirection: "expense" },
    ],
  });
});

it("still rejects a payment row that lost its amount, and a file without an amount column", () => {
  const header = "Date,Type,Amount (total),Name,ID\n";
  expect(previewFinanceCsv("venmo", header + "2026-11-03,Payment,,Alex,1001", "USD")).toEqual({
    problem: expect.stringContaining("Line 2 has no amount"),
  });
  expect(previewFinanceCsv("venmo", header + ",,,Alex,1001", "USD")).toEqual({
    problem: expect.stringContaining("Line 2 has no amount"),
  });
  expect(previewFinanceCsv("venmo", "Name,Note\nAlex,Dinner", "USD")).toEqual({
    problem: expect.stringContaining("Line 2 has no amount"),
  });
});
