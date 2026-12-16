import { parseFinanceCsv } from "./finance-csv.js";

describe("finance CSV parsing", () => {
  it("parses quoted PayPal-style exports and stable provider identifiers", () => {
    expect(
      parseFinanceCsv(
        "paypal",
        'Date,Name,Amount,Transaction ID,Note\r\n07/19/2026,"Trader, Joe’s",12.50,pp-1,"Weekly, groceries"',
      ),
    ).toMatchObject([
      {
        amount: 12.5,
        date: "2026-07-19",
        direction: "expense",
        externalId: "pp-1",
        merchant: "Trader, Joe’s",
        notes: "Weekly, groceries",
      },
    ]);
  });

  it("normalizes alternate headers, credits, and fallback identifiers", () => {
    expect(
      parseFinanceCsv(
        "venmo",
        "Date & Time,From,Amount (total),Type\n2026-07-19 12:00,Alex,-$5.00,Payment Received",
      ),
    ).toMatchObject([
      {
        amount: 5,
        date: "2026-07-19",
        direction: "income",
        externalId: expect.stringMatching(/^fallback:/),
        merchant: "Alex",
        notes: null,
      },
    ]);
    expect(
      parseFinanceCsv(
        "zelle",
        "Initiated Date,Description,Net Amount,Status\n7/19/26,Landlord,($900),Sent",
      ),
    ).toMatchObject([{ amount: 900, direction: "expense", merchant: "Landlord" }]);
    expect(
      parseFinanceCsv("paypal", 'Date,Description,Amount\n2026-07-19,"A ""quoted"" merchant",5'),
    ).toMatchObject([{ merchant: 'A "quoted" merchant' }]);
    expect(
      parseFinanceCsv("paypal", "Date,Description,Amount\n2026-07-19,Refund,-7"),
    ).toMatchObject([{ direction: "income" }]);
    expect(
      parseFinanceCsv("paypal", "Date,Description,Amount,Note\n2026-07-19,Transfer,-7"),
    ).toMatchObject([{ direction: "income" }]);
  });

  it("rejects conflicting IDs and impossible dates, skips unsupported rows, and ignores funding IDs", () => {
    const csv =
      "Date,Name,Amount,Funding Source ID,Status,Currency\n2026-01-01,A,5,x,Completed,USD\n2026-01-01,B,6,x,Completed,USD\n2026-01-02,C,1,x,Cancelled,EUR\n2026-01-02,D,1,x,Completed,EUR";
    const rows = parseFinanceCsv("paypal", csv, "USD");
    expect(rows).toMatchObject([
      { merchant: "A", identified: false, currencyCode: "USD" },
      { merchant: "B", identified: false },
    ]);
    expect(rows[0]?.externalId).not.toBe(rows[1]?.externalId);
    expect(() =>
      parseFinanceCsv("paypal", csv.replace("Funding Source ID", "Transaction ID")),
    ).toThrow("different details");
    expect(() => parseFinanceCsv("paypal", csv.replace("2026-01-01", "2026-02-30"))).toThrow(
      "date that cannot be read",
    );
  });

  it("rejects malformed exports before anything reaches storage", () => {
    expect(() => parseFinanceCsv("paypal", "Date,Amount\n")).toThrow("header row and at least one");
    expect(() => parseFinanceCsv("paypal", "Date,Amount\n2026-07-19,0")).toThrow(
      "amount that cannot be read",
    );
    expect(() => parseFinanceCsv("paypal", "Date,Amount\nnot-a-date,1")).toThrow(
      "date that cannot be read",
    );
    expect(() => parseFinanceCsv("paypal", "Date,Amount\n13/40/2026,1")).toThrow(
      "date that cannot be read",
    );
    expect(() => parseFinanceCsv("paypal", 'Date,Amount\n2026-07-19,"1')).toThrow("never closed");
  });
});

it("preserves signed transfer evidence and negative PayPal refunds", () => {
  expect(
    parseFinanceCsv(
      "venmo",
      "Date,Type,Amount (total)\n2026-07-01,Standard Transfer,-20\n2026-07-02,Instant Transfer,+15",
    ),
  ).toMatchObject([
    { direction: "transfer", providerDirection: "expense" },
    { direction: "transfer", providerDirection: "income" },
  ]);
  expect(
    parseFinanceCsv("paypal", "Date,Type,Net\n2026-07-01,Refund,-20\n2026-07-02,Refund,15"),
  ).toMatchObject([{ direction: "expense" }, { direction: "income" }]);
  expect(() =>
    parseFinanceCsv(
      "venmo",
      "Date,Type,Amount (total),ID\n2026-07-01,Standard Transfer,-20,1\n2026-07-01,Standard Transfer,20,1",
    ),
  ).toThrow("different details");
});
