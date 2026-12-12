// @vitest-environment jsdom
import { ApiClientError } from "@personal-os/api-client";
import { QueryClient } from "@tanstack/react-query";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { preferenceSession } from "../workspace-settings/account-save-session";
import { submitManualCreation } from "./manual-creation";

const api = vi.hoisted(() => ({
  getMe: vi.fn(),
  createFinanceAccount: vi.fn(),
  createFinanceTransaction: vi.fn(),
  recoverFinanceCreation: vi.fn(),
}));
vi.mock("@/api", () => ({ api }));
const account = {
  kind: "account",
  input: {
    balance: 105.25,
    institution: "Household Bank",
    name: "School fees",
    kind: "cash",
    currencyCode: null,
    provider: "manual",
  },
} as const;
const corrected = { ...account, input: { ...account.input, name: "Tuition" } };
const transaction = {
  kind: "transaction",
  input: {
    accountId: "private-account",
    amount: 19.25,
    category: "Dining",
    categoryConfidence: null,
    direction: "expense",
    merchant: "Secret Cafe",
    notes: null,
  },
} as const;
const owner = "private-owner";
function openSession(id = owner) {
  const cache = new QueryClient();
  cache.setQueryData(["me"], { id });
  const captured = { ...preferenceSession(cache) };
  return {
    cache,
    save: (
      draft: Parameters<typeof submitManualCreation>[2],
      approval?: Parameters<typeof submitManualCreation>[3],
    ) => submitManualCreation(cache, captured, draft, approval),
  };
}
const offline = new Error("lost response");
const saved = { state: "completed", id: "prior-created-id" };
beforeEach(() => {
  vi.resetAllMocks();
  api.getMe.mockResolvedValue({ id: owner, planningTimezone: "America/New_York" });
  api.createFinanceAccount.mockResolvedValue({ id: "saved-account" });
  api.createFinanceTransaction.mockResolvedValue({ id: "saved-transaction" });
  api.recoverFinanceCreation.mockResolvedValue({ state: "unknown" });
});
afterEach(() => {
  localStorage.clear();
  vi.restoreAllMocks();
});

it("resends the same request after reload across midnight, without storing personal or ledger values", async () => {
  const clock = vi.spyOn(Date, "now").mockReturnValue(Date.parse("2026-09-01T03:59:59Z"));
  api.createFinanceTransaction.mockRejectedValueOnce(offline);
  await expect(openSession().save(transaction)).rejects.toThrow(offline);
  const request = api.createFinanceTransaction.mock.calls[0]?.[0];
  expect(request).toMatchObject({ date: "2026-08-31", idempotencyKey: expect.any(String) });
  const stored = JSON.stringify(localStorage);
  expect(stored).toContain(request.idempotencyKey);
  for (const value of [owner, "private-account", "Dining", "Secret Cafe", "19.25", "2026-08-31"])
    expect(stored).not.toContain(value);
  clock.mockReturnValue(Date.parse("2026-09-01T04:00:01Z"));
  await expect(openSession().save(transaction)).resolves.toMatchObject({ saved: true });
  expect(api.recoverFinanceCreation).toHaveBeenCalledExactlyOnceWith({
    kind: "transaction",
    idempotencyKey: request.idempotencyKey,
  });
  expect(api.createFinanceTransaction.mock.calls).toEqual([[request], [request]]);
  expect(localStorage.length).toBe(0);
});

it("isolates a lost account response by owner and operation and does not infer success from a similar account", async () => {
  api.createFinanceAccount.mockRejectedValueOnce(offline);
  await expect(openSession().save(account)).rejects.toThrow(offline);
  const key = api.createFinanceAccount.mock.calls[0]?.[0].idempotencyKey;
  expect(JSON.stringify(localStorage)).not.toMatch(/Household|School|105\.25|private-owner/);
  api.getMe.mockResolvedValueOnce({ id: "another-owner" });
  await expect(openSession("another-owner").save(account)).resolves.toMatchObject({ saved: true });
  await openSession().save(transaction);
  expect(api.recoverFinanceCreation).not.toHaveBeenCalled();
  expect(api.createFinanceAccount.mock.calls[1]?.[0].idempotencyKey).not.toEqual(key);
  api.recoverFinanceCreation.mockResolvedValue(saved);
  await expect(openSession().save(account)).resolves.toMatchObject({ saved: true });
  expect(api.recoverFinanceCreation).toHaveBeenCalledExactlyOnceWith({
    kind: "account",
    idempotencyKey: key,
  });
  expect(api.createFinanceAccount).toHaveBeenCalledTimes(2);
  expect(localStorage.length).toBe(0);
});

it("blocks while pending or unreachable and rotates only after a confirmed failure", async () => {
  api.createFinanceAccount.mockRejectedValueOnce(offline);
  const { save } = openSession();
  await expect(save(account)).rejects.toThrow(offline);
  const initial = api.createFinanceAccount.mock.calls[0]?.[0];
  api.recoverFinanceCreation
    .mockResolvedValueOnce({ state: "pending" })
    .mockRejectedValueOnce(offline)
    .mockResolvedValueOnce({ state: "failed" });
  expect((await save(corrected)).message).toMatch(/in progress/);
  await expect(save(corrected)).rejects.toThrow(offline);
  expect(api.createFinanceAccount).toHaveBeenCalledOnce();
  await expect(save(corrected)).resolves.toMatchObject({ saved: true });
  expect(api.recoverFinanceCreation.mock.calls).toEqual(
    Array.from({ length: 3 }, () => [{ kind: "account", idempotencyKey: initial.idempotencyKey }]),
  );
  expect(api.createFinanceAccount).toHaveBeenLastCalledWith({
    ...corrected.input,
    idempotencyKey: expect.not.stringMatching(initial.idempotencyKey),
  });
});

it.each([
  "conflict",
  "lost response",
])("requires inspection if a changed retry races the original request and ends in %s", async (mode) => {
  api.createFinanceAccount
    .mockRejectedValueOnce(offline)
    .mockRejectedValueOnce(
      mode === "conflict"
        ? new ApiClientError({ status: 409, code: "conflict", message: "changed" })
        : offline,
    );
  const { save } = openSession();
  await expect(save(account)).rejects.toThrow(offline);
  const firstKey = api.createFinanceAccount.mock.calls[0]?.[0].idempotencyKey;
  const retry = await save(corrected);
  expect(retry.approval?.action).toBe("retry");
  const anotherEdit = { ...corrected, input: { ...corrected.input, name: "Newer edit" } };
  expect((await save(anotherEdit, retry.approval)).approval?.action).toBe("retry");
  expect(api.createFinanceAccount).toHaveBeenCalledOnce();
  api.recoverFinanceCreation.mockResolvedValueOnce({ state: "unknown" }).mockResolvedValue(saved);
  const second = save(corrected, retry.approval);
  if (mode === "lost response") await expect(second).rejects.toThrow(offline);
  const result = mode === "conflict" ? await second : await openSession().save(corrected);
  expect(api.createFinanceAccount).toHaveBeenLastCalledWith({
    ...corrected.input,
    idempotencyKey: firstKey,
  });
  expect(result.saved).toBeFalsy();
  expect(result.approval).toMatchObject({ action: "separate", savedId: saved.id });
  expect(api.createFinanceAccount).toHaveBeenCalledTimes(2);
});

it("never submits or releases a receipt after an owner change during recovery", async () => {
  api.createFinanceAccount.mockRejectedValueOnce(offline);
  const { save, cache } = openSession();
  await expect(save(account)).rejects.toThrow(offline);
  const marker = JSON.stringify(localStorage);
  api.recoverFinanceCreation.mockImplementationOnce(async () => {
    cache.setQueryData(["me"], { id: "other" });
    cache.setQueryData(["me"], { id: owner });
    return saved;
  });
  expect((await save(account)).message).toMatch(/session changed/);
  expect(JSON.stringify(localStorage)).toEqual(marker);
  expect(api.createFinanceAccount).toHaveBeenCalledOnce();
});

it("does not issue an unprotected write if retry storage is unavailable", async () => {
  vi.spyOn(Storage.prototype, "setItem").mockImplementation(() => {
    throw new Error("quota");
  });
  expect((await openSession().save(account)).message).toMatch(/browser storage/);
  expect(api.createFinanceAccount).not.toHaveBeenCalled();
});

it("checks the authenticated owner before recovering or resubmitting a previous save", async () => {
  const { save } = openSession();
  api.createFinanceAccount.mockRejectedValueOnce(offline);
  await expect(save(account)).rejects.toThrow(offline);
  api.getMe.mockResolvedValueOnce({ id: "new-login" });
  expect((await save(account)).message).toMatch(/session changed/);
  expect(api.recoverFinanceCreation).not.toHaveBeenCalled();
  expect(api.createFinanceAccount).toHaveBeenCalledOnce();
});

it.each([
  "pending_review",
  "needs_input",
])("keeps %s distinct from a saved transaction", async (status) => {
  api.createFinanceTransaction.mockResolvedValue({ status });
  const outcome = await openSession().save(transaction);
  expect(outcome.submitted).toBe(true);
  expect(outcome.saved).toBeFalsy();
  expect(outcome.message).toMatch(/review|More information/);
  expect(localStorage.length).toBe(0);
});

it("retains the original key if the response does not confirm a created record", async () => {
  api.createFinanceAccount.mockResolvedValueOnce({});
  const { save } = openSession();
  await expect(save(account)).rejects.toThrow("Missing account confirmation");
  api.recoverFinanceCreation.mockResolvedValueOnce(saved);
  await expect(save(account)).resolves.toMatchObject({ saved: true });
  expect(api.createFinanceAccount).toHaveBeenCalledOnce();
});

it("guards an invalid stored attempt instead of silently starting a second operation", async () => {
  const { save } = openSession();
  api.createFinanceAccount.mockRejectedValueOnce(offline);
  await expect(save(account)).rejects.toThrow(offline);
  const slot = localStorage.key(0);
  if (!slot) throw new Error("Expected a pending creation");
  localStorage.setItem(slot, JSON.stringify({ key: "invalid", digest: "stale" }));
  expect((await save(account)).message).toMatch(/browser storage/);
  expect(api.createFinanceAccount).toHaveBeenCalledOnce();
  expect(api.recoverFinanceCreation).not.toHaveBeenCalled();
});

it("guards a submission started from a signed-out form", async () => {
  const { cache, save } = openSession();
  cache.removeQueries({ queryKey: ["me"] });
  expect((await save(account)).message).toMatch(/session changed/);
  expect(api.getMe).not.toHaveBeenCalled();
  expect(api.createFinanceAccount).not.toHaveBeenCalled();
});

it.each([
  "checking owner",
  "checking receipt",
])("stops if another tab updates the attempt while %s", async (when) => {
  const { save } = openSession();
  api.createFinanceAccount.mockRejectedValueOnce(offline);
  await expect(save(account)).rejects.toThrow(offline);
  const otherTab = () => localStorage.clear();
  if (when === "checking owner")
    api.getMe.mockImplementationOnce(async () => {
      otherTab();
      return { id: owner };
    });
  else
    api.recoverFinanceCreation.mockImplementationOnce(async () => {
      otherTab();
      return saved;
    });
  expect((await save(account)).saved).toBeFalsy();
  expect(api.createFinanceAccount).toHaveBeenCalledOnce();
});

it.each([
  "success",
  "rejected",
  "pending_review",
  "conflict",
])("retains a receipt and ignores a late %s after sign-out", async (outcome) => {
  const { cache, save } = openSession();
  const signOut = () => cache.removeQueries({ queryKey: ["me"] });
  api.createFinanceTransaction.mockImplementationOnce(async () => {
    if (outcome === "conflict")
      throw new ApiClientError({ status: 409, code: "conflict", message: "Changed" });
    signOut();
    if (outcome === "rejected") throw offline;
    if (outcome === "pending_review") return { status: outcome };
    return { id: "created" };
  });
  api.recoverFinanceCreation.mockImplementationOnce(async () => {
    signOut();
    return saved;
  });
  expect((await save(transaction)).message).toMatch(/session changed/);
  expect(localStorage.length).toBe(1);
  expect(api.createFinanceTransaction).toHaveBeenCalledOnce();
});

it("rejects an incomplete transaction response and accepts an applied result under the same key", async () => {
  const { save } = openSession();
  api.createFinanceTransaction
    .mockResolvedValueOnce({ status: "applied", result: {} })
    .mockResolvedValueOnce({ status: "applied", result: { id: "recorded" } });
  await expect(save(transaction)).rejects.toThrow("Missing transaction confirmation");
  await expect(save(transaction)).resolves.toMatchObject({ saved: true });
  expect(api.createFinanceTransaction.mock.calls[0]).toEqual(
    api.createFinanceTransaction.mock.calls[1],
  );
});

it("recovers after a rejected key only when its receipt confirms failure", async () => {
  const { save } = openSession();
  const conflict = new ApiClientError({ status: 409, code: "conflict", message: "Changed" });
  api.createFinanceAccount.mockRejectedValueOnce(conflict);
  api.recoverFinanceCreation.mockResolvedValueOnce({ state: "failed" });
  await expect(save(account)).rejects.toBe(conflict);
  expect(localStorage.length).toBe(0);
  await expect(save(corrected)).resolves.toMatchObject({ saved: true });
  expect(api.createFinanceAccount.mock.calls[0]?.[0].idempotencyKey).not.toEqual(
    api.createFinanceAccount.mock.calls[1]?.[0].idempotencyKey,
  );
});

it("does not queue a second tab behind a save that will clear its key", async () => {
  const request = vi.fn(
    async (_slot: string, _options: unknown, run: (lock: object | null) => Promise<unknown>) =>
      run(null),
  );
  const original = Object.getOwnPropertyDescriptor(navigator, "locks");
  try {
    Object.defineProperty(navigator, "locks", { configurable: true, value: { request } });
    expect((await openSession().save(account)).message).toMatch(/in progress/);
    expect(request).toHaveBeenCalledWith(
      expect.not.stringContaining(owner),
      { ifAvailable: true },
      expect.any(Function),
    );
    expect(api.createFinanceAccount).not.toHaveBeenCalled();
    request.mockImplementationOnce(async (_slot, _options, run) => run({}));
    expect((await openSession().save(account)).saved).toBe(true);
    expect(api.createFinanceAccount).toHaveBeenCalledOnce();
  } finally {
    if (original) Object.defineProperty(navigator, "locks", original);
    else Reflect.deleteProperty(navigator, "locks");
  }
});
