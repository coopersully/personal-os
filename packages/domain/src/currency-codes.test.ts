import { afterEach, expect, it, vi } from "vitest";

afterEach(() => {
  vi.unstubAllGlobals();
  vi.resetModules();
});

const phone = async () => {
  // What the iPhone app's engine has: no ListFormat, PluralRules or supportedValuesOf.
  const { Collator, DateTimeFormat, NumberFormat } = Intl;
  vi.stubGlobal("Intl", { Collator, DateTimeFormat, NumberFormat });
  vi.resetModules();
  return import("./index.js");
};

it("recognizes currencies the same with and without the runtime's own list", async () => {
  const codes = ["USD", "EUR", "JPY", "ZZZ", "usd", ""];
  const { isKnownCurrency } = await import("./currency-codes.js");
  const here = codes.map(isKnownCurrency);
  const { isKnownCurrency: onPhone } = await phone();
  expect(codes.map(onPhone)).toEqual(here);
  expect(here).toEqual([true, true, true, false, false, false]);
});

it("reads confirmed money on the iPhone's engine", async () => {
  const { financePlanningEvidenceCurrencySchema: currency } = await phone();
  expect(currency.safeParse("USD").success).toBe(true);
  expect(currency.safeParse("JPY").success).toBe(false);
  expect(currency.safeParse("ZZZ").success).toBe(false);
});
