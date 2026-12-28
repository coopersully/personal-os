import { describe, expect, it, vi } from "vitest";
import { heldUpkeepTexts, nextUpkeepQuestions } from "./question-limit.js";

const row = (id: string, merchant: string, impactAmount: number) => ({
  id,
  impactAmount,
  merchant,
});

describe("nextUpkeepQuestions", () => {
  const rows = [
    row("market-small", "Market", 100),
    row("market-large", "Market", 900),
    row("rent", "Landlord", 500),
    row("coffee", "Cafe", 5),
  ];
  const pick = (slots: number) =>
    nextUpkeepQuestions(rows, (item) => item.merchant, slots).map((item) => item.id);

  it("asks once per merchant before asking about the same merchant again", () => {
    expect(pick(3)).toEqual(["market-small", "rent", "coffee"]);
    expect(pick(4)).toEqual(["market-small", "rent", "coffee", "market-large"]);
  });

  it("asks about a payment app only once, because its name says nothing about the person", () => {
    const payments = [row("small", "Venmo", 100), row("large", "Venmo", 900)];
    expect(nextUpkeepQuestions(payments, (item) => item.merchant, 5)).toEqual([payments[0]]);
  });

  it("asks about recent charges first, then about older merchants once each", () => {
    const history = [
      { ...row("old-large", "Dentist", 9_000), recent: false },
      { ...row("old-again", "Dentist", 8_000), recent: false },
      { ...row("old-known", "Market", 7_000), recent: false },
      { ...row("new-small", "Market", 10), recent: true },
      { ...row("new-again", "Market", 5), recent: true },
    ];
    const ids = nextUpkeepQuestions(history, (item) => item.merchant, 5).map((item) => item.id);
    expect(ids).toEqual(["new-small", "new-again", "old-large"]);
  });

  it("asks nothing when no place is free", () => {
    expect(pick(0)).toEqual([]);
    expect(pick(-4)).toEqual([]);
  });
});

describe("heldUpkeepTexts", () => {
  const db = (rows: unknown[]) => ({ execute: vi.fn(async () => ({ rows })) }) as never;

  it("reads nothing when there is no question to text", async () => {
    await expect(heldUpkeepTexts(db([]), "user", [])).resolves.toEqual(new Set());
  });

  it("holds new upkeep questions while texted ones wait, and nothing else", async () => {
    const asked = [
      { id: "texted-1", texted: true },
      { id: "texted-2", texted: true },
      { id: "new-1", texted: false },
      { id: "new-2", texted: false },
    ];
    await expect(
      heldUpkeepTexts(db(asked), "user", ["agent-question", "texted-1", "new-1", "new-2"]),
    ).resolves.toEqual(new Set(["new-2"]));
  });
});
