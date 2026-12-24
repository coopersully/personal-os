import { beforeEach, expect, it, vi } from "vitest";
import { saveShopRules } from "./shop-rules";

vi.mock("expo-crypto", () => ({ randomUUID: () => crypto.randomUUID() }));
const previewFinanceRule = vi.fn();
const manageFinanceRule = vi.fn();
const api = { previewFinanceRule, manageFinanceRule } as never;
const saved = (data: unknown) => ({ outcome: "completed", data, communication: { headline: "" } });
beforeEach(() => {
  vi.resetAllMocks();
  previewFinanceRule.mockImplementation(async ({ merchant = "" }: { merchant?: string }) => ({
    prior: merchant === "KNOWN" ? { category: "Dining" } : null,
    revision: `after ${merchant}`,
  }));
  manageFinanceRule.mockImplementation(async ({ merchant }: { merchant: string }) =>
    saved({ id: `rule ${merchant}` }),
  );
});

it("remembers every way a bank writes the shop, and forgets them again", async () => {
  const rules = await saveShopRules(api, ["CAFE", "Cafe 12", "CAFE"], "Coffee");
  expect(manageFinanceRule.mock.calls.map(([input]) => [input.operation, input.merchant])).toEqual([
    ["create", "CAFE"],
    ["create", "Cafe 12"],
  ]);
  await rules.undo();
  expect(manageFinanceRule.mock.calls.slice(2).map(([input]) => input.ruleId)).toEqual([
    "rule Cafe 12",
    "rule CAFE",
  ]);
  const keys = manageFinanceRule.mock.calls.map(([input]) => input.idempotencyKey);
  expect(new Set(keys).size).toBe(4);
});

it("puts back the rule it replaced and leaves one that already says it", async () => {
  await saveShopRules(api, ["KNOWN"], "Dining");
  expect(manageFinanceRule).not.toHaveBeenCalled();
  const rules = await saveShopRules(api, ["KNOWN"], "Coffee");
  await rules.undo();
  expect(manageFinanceRule).toHaveBeenLastCalledWith(
    expect.objectContaining({ operation: "create", merchant: "KNOWN", category: "Dining" }),
  );
});

it("remembers a shop whole or not at all", async () => {
  manageFinanceRule
    .mockResolvedValueOnce(saved({ id: "first" }))
    .mockResolvedValueOnce({ outcome: "failed", communication: { headline: "Not allowed" } });
  await expect(saveShopRules(api, ["CAFE", "Cafe 12"], "Coffee")).rejects.toThrow("Not allowed");
  expect(manageFinanceRule).toHaveBeenLastCalledWith(
    expect.objectContaining({ operation: "remove", ruleId: "first" }),
  );
});

it("forgets every other spelling when one can't be forgotten", async () => {
  const rules = await saveShopRules(api, ["CAFE", "Cafe 12"], "Coffee");
  manageFinanceRule.mockRejectedValueOnce(new Error("offline"));
  await expect(rules.undo()).rejects.toThrow("offline");
  expect(manageFinanceRule).toHaveBeenLastCalledWith(
    expect.objectContaining({ operation: "remove", ruleId: "rule CAFE" }),
  );
});
