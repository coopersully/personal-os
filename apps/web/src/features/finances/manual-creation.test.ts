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
  const mounted = { current: null };
  return {
    cache,
    save: (
      draft: Parameters<typeof submitManualCreation>[2],
      approval?: Parameters<typeof submitManualCreation>[3],
    ) => submitManualCreation(cache, captured, draft, approval, mounted),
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
  expect(request).toMatchObject({
    expectedOwnerId: owner,
    date: "2026-08-31",
    idempotencyKey: expect.any(String),
  });
  const stored = JSON.stringify(localStorage);
  expect(stored).toContain(request.idempotencyKey);
  for (const value of [owner, "private-account", "Dining", "Secret Cafe", "19.25", "2026-08-31"])
    expect(stored).not.toContain(value);
  clock.mockReturnValue(Date.parse("2026-09-01T04:00:01Z"));
  api.getMe.mockResolvedValue({ id: owner, planningTimezone: "Asia/Tokyo" });
  await expect(openSession().save(transaction)).resolves.toMatchObject({ saved: true });
  expect(api.recoverFinanceCreation).toHaveBeenCalledExactlyOnceWith({
    kind: "transaction",
    expectedOwnerId: owner,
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
    expectedOwnerId: owner,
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
    Array.from({ length: 3 }, () => [
      { kind: "account", expectedOwnerId: owner, idempotencyKey: initial.idempotencyKey },
    ]),
  );
  expect(api.createFinanceAccount).toHaveBeenLastCalledWith({
    ...corrected.input,
    expectedOwnerId: owner,
    idempotencyKey: expect.not.stringMatching(initial.idempotencyKey),
  });
});

it.each(["conflict", "lost response"])(
  "requires inspection if a changed retry races the original request and ends in %s",
  async (mode) => {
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
      expectedOwnerId: owner,
      idempotencyKey: firstKey,
    });
    expect(result.saved).toBeFalsy();
    expect(result.approval).toMatchObject({ action: "separate", savedId: saved.id });
    expect(api.createFinanceAccount).toHaveBeenCalledTimes(2);
  },
);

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

it.each(["pending_review", "needs_input"])(
  "keeps %s distinct from a saved transaction",
  async (status) => {
    api.createFinanceTransaction.mockResolvedValue({ status });
    const outcome = await openSession().save(transaction);
    expect(outcome.submitted).toBe(true);
    expect(outcome.saved).toBeFalsy();
    expect(outcome.message).toMatch(/review|More information/);
    expect(localStorage.length).toBe(0);
  },
);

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

it.each(["checking owner", "checking receipt"])(
  "stops if another tab updates the attempt while %s",
  async (when) => {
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
  },
);

it.each(["success", "rejected", "pending_review", "conflict"])(
  "retains a receipt and ignores a late %s after sign-out",
  async (outcome) => {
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
  },
);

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

it.each(["cleared", "replaced"])(
  "checks the mounted attempt after a second tab has %s the shared marker",
  async (state) => {
    const first = openSession();
    api.createFinanceAccount.mockRejectedValueOnce(offline);
    await expect(first.save(account)).rejects.toThrow(offline);
    const original = api.createFinanceAccount.mock.calls[0]?.[0];
    api.recoverFinanceCreation.mockResolvedValue(saved);
    await expect(openSession().save(account)).resolves.toMatchObject({ saved: true });
    expect(localStorage.length).toBe(0);
    if (state === "replaced") {
      api.createFinanceAccount.mockRejectedValueOnce(offline);
      await expect(openSession().save(corrected)).rejects.toThrow(offline);
    }
    const before = JSON.stringify(localStorage);
    const creates = api.createFinanceAccount.mock.calls.length;
    const review = await first.save(account);
    expect(review.saved).toBeFalsy();
    expect(review.approval).toMatchObject({ action: "separate", savedId: saved.id });
    expect(api.recoverFinanceCreation).toHaveBeenLastCalledWith({
      kind: "account",
      expectedOwnerId: owner,
      idempotencyKey: original.idempotencyKey,
    });
    expect(api.createFinanceAccount).toHaveBeenCalledTimes(creates);
    expect(JSON.stringify(localStorage)).toEqual(before);
  },
);

it("does not overwrite a newer tab's unknown attempt while retrying an older request", async () => {
  const { save } = openSession();
  api.createFinanceAccount.mockRejectedValue(offline);
  await expect(save(account)).rejects.toThrow(offline);
  const key = api.createFinanceAccount.mock.calls[0]?.[0].idempotencyKey;
  localStorage.clear();
  await expect(openSession().save(corrected)).rejects.toThrow(offline);
  const before = JSON.stringify(localStorage);
  expect((await save(account)).message).toMatch(/other account save/);
  expect(api.recoverFinanceCreation).toHaveBeenCalledExactlyOnceWith({
    kind: "account",
    expectedOwnerId: owner,
    idempotencyKey: key,
  });
  expect(api.createFinanceAccount).toHaveBeenCalledTimes(2);
  expect(JSON.stringify(localStorage)).toEqual(before);
});

const invalid = new ApiClientError({
  status: 400,
  code: "invalid_request",
  message: "Invalid amount",
});

it("releases a fresh validation failure so an unrelated transaction is dated today", async () => {
  const clock = vi.spyOn(Date, "now").mockReturnValue(Date.parse("2026-09-01T03:59:59Z"));
  const { save } = openSession();
  api.createFinanceTransaction.mockRejectedValueOnce(invalid);
  await expect(save(transaction)).rejects.toBe(invalid);
  expect(localStorage.length).toBe(0);
  clock.mockReturnValue(Date.parse("2026-09-01T04:00:01Z"));
  await expect(
    save({ ...transaction, input: { ...transaction.input, merchant: "Books" } }),
  ).resolves.toMatchObject({ saved: true });
  expect(api.recoverFinanceCreation).not.toHaveBeenCalled();
  const [original, next] = api.createFinanceTransaction.mock.calls.map(([request]) => request);
  expect(original.date).toBe("2026-08-31");
  expect(next.date).toBe("2026-09-01");
  expect(next.idempotencyKey).not.toBe(original.idempotencyKey);
});

it("retains the original key when only its replay fails validation", async () => {
  const { save } = openSession();
  api.createFinanceAccount.mockRejectedValueOnce(offline).mockRejectedValueOnce(invalid);
  await expect(save(account)).rejects.toBe(offline);
  const key = api.createFinanceAccount.mock.calls[0]?.[0].idempotencyKey;
  await expect(save(account)).rejects.toBe(invalid);
  expect(JSON.stringify(localStorage)).toContain(key);
  api.recoverFinanceCreation.mockResolvedValueOnce(saved);
  await expect(save(account)).resolves.toMatchObject({ saved: true });
  expect(api.createFinanceAccount).toHaveBeenCalledTimes(2);
});

it("requires fresh confirmation if a removed record is discovered during conflict recovery", async () => {
  const { save } = openSession();
  api.createFinanceTransaction.mockRejectedValueOnce(
    new ApiClientError({ status: 409, code: "conflict", message: "Removed" }),
  );
  api.recoverFinanceCreation.mockResolvedValue({ state: "removed" });
  const first = await save(transaction);
  expect(first.approval?.action).toBe("replace");
  expect(first.saved).toBeFalsy();
  const edited = { ...transaction, input: { ...transaction.input, amount: 17 } };
  const second = await save(edited, first.approval);
  expect(second.approval?.action).toBe("replace");
  expect(api.createFinanceTransaction).toHaveBeenCalledOnce();
  await expect(save(edited, second.approval)).resolves.toMatchObject({ saved: true });
  const [original, replacement] = api.createFinanceTransaction.mock.calls.map(
    ([request]) => request,
  );
  expect(replacement.idempotencyKey).not.toBe(original.idempotencyKey);
  expect(replacement.amount).toBe(17);
  expect(api.recoverFinanceCreation.mock.calls).toEqual(
    Array.from({ length: 3 }, () => [
      { kind: "transaction", expectedOwnerId: owner, idempotencyKey: original.idempotencyKey },
    ]),
  );
});

it("requires inspection when a second tab won the same transaction key with a different amount", async () => {
  const tabA = openSession();
  const tabB = openSession();
  const first = { ...transaction, input: { ...transaction.input, amount: 2400 } };
  const edited = { ...transaction, input: { ...transaction.input, amount: 2900 } };
  api.createFinanceTransaction.mockRejectedValueOnce(offline);
  await expect(tabA.save(first)).rejects.toThrow(offline);
  const retry = await tabB.save(edited);
  expect(retry.approval?.action).toBe("retry");
  await expect(tabB.save(edited, retry.approval)).resolves.toMatchObject({ saved: true });
  const [sent, winner] = api.createFinanceTransaction.mock.calls.map(([request]) => request);
  expect(sent.amount).toBe(2400);
  expect(winner).toEqual({ ...sent, amount: 2900 });
  expect(localStorage.length).toBe(0);
  api.recoverFinanceCreation.mockResolvedValue({ state: "completed", id: "saved-transaction" });
  const review = await tabA.save(first);
  expect(review.saved).toBeFalsy();
  expect(review.approval).toMatchObject({
    action: "separate",
    savedId: "saved-transaction",
    key: sent.idempotencyKey,
  });
  expect(api.createFinanceTransaction).toHaveBeenCalledTimes(2);
});

it("keeps an unknown replay ambiguous after losing the shared marker and a second response", async () => {
  const tabA = openSession();
  api.createFinanceAccount.mockRejectedValue(offline);
  await expect(tabA.save(account)).rejects.toThrow(offline);
  localStorage.clear();
  const retry = await tabA.save(account);
  expect(retry.approval?.action).toBe("retry");
  expect(api.createFinanceAccount).toHaveBeenCalledOnce();
  await expect(tabA.save(account, retry.approval)).rejects.toThrow(offline);
  expect(api.createFinanceAccount.mock.calls[0]).toEqual(api.createFinanceAccount.mock.calls[1]);
  api.recoverFinanceCreation.mockResolvedValue(saved);
  const review = await openSession().save(account);
  expect(review.saved).toBeFalsy();
  expect(review.approval).toMatchObject({ action: "separate", savedId: saved.id });
  expect(api.createFinanceAccount).toHaveBeenCalledTimes(2);
});

it("rechecks the chosen day if the user changes fields again while reviewing an older transaction", async () => {
  const clock = vi.spyOn(Date, "now").mockReturnValue(Date.parse("2026-09-01T03:59:59Z"));
  const { save } = openSession();
  api.createFinanceTransaction.mockRejectedValueOnce(offline);
  await expect(save(transaction)).rejects.toBe(offline);
  const first = api.createFinanceTransaction.mock.calls[0]?.[0];
  clock.mockReturnValue(Date.parse("2026-09-01T04:00:01Z"));
  const changed = await save({ ...transaction, input: { ...transaction.input, amount: 35 } });
  const selectToday = (result: typeof changed) => {
    const approval = result.approval;
    if (!approval?.dates) throw new Error("Expected a choice of transaction date");
    return { ...approval, dates: { ...approval.dates, selected: approval.dates.today } };
  };
  const reverted = await save(transaction, selectToday(changed));
  expect(reverted.approval?.dates?.selected).toBe("");
  expect(api.createFinanceTransaction).toHaveBeenCalledOnce();
  await expect(save(transaction, selectToday(reverted))).resolves.toMatchObject({ saved: true });
  expect(api.createFinanceTransaction).toHaveBeenLastCalledWith({ ...first, date: "2026-09-01" });
});

it("still inspects an uncertain transaction from an older instant-based retry key", async () => {
  vi.spyOn(Date, "now").mockReturnValue(Date.parse("2026-09-02T15:00:00Z"));
  api.createFinanceTransaction.mockRejectedValueOnce(offline);
  await expect(openSession().save(transaction)).rejects.toBe(offline);
  const slot = localStorage.key(0);
  if (!slot) throw new Error("Expected a pending creation");
  const key = `${Date.parse("2026-09-01T03:59:59Z")}-${crypto.randomUUID()}`;
  localStorage.setItem(slot, JSON.stringify({ key, digest: "ambiguous" }));
  const found = await openSession().save(transaction);
  expect(found.approval).toMatchObject({
    key,
    dates: { original: "2026-08-31", today: "2026-09-02" },
  });
  expect(api.createFinanceTransaction).toHaveBeenCalledOnce();
});

function chooseRetryDate(
  result: Awaited<ReturnType<typeof submitManualCreation>>,
  selected: string,
) {
  const approval = result.approval;
  if (!approval?.dates) throw new Error("Expected a date choice");
  return { ...approval, dates: { ...approval.dates, selected } };
}

it("keeps the selected original day when a delayed failure rotates the transaction key", async () => {
  const clock = vi.spyOn(Date, "now").mockReturnValue(Date.parse("2026-08-31T16:00:00Z"));
  const { save } = openSession();
  const edited = { ...transaction, input: { ...transaction.input, amount: 25 } };
  api.createFinanceTransaction.mockRejectedValueOnce(offline).mockRejectedValueOnce(offline);
  await expect(save(transaction)).rejects.toThrow(offline);
  clock.mockReturnValue(Date.parse("2026-09-01T16:00:00Z"));
  const choice = await save(edited);
  api.recoverFinanceCreation.mockResolvedValueOnce({ state: "failed" });
  await expect(save(edited, chooseRetryDate(choice, "2026-08-31"))).rejects.toThrow(offline);
  const [original, retry] = api.createFinanceTransaction.mock.calls.map(([request]) => request);
  expect(retry.idempotencyKey).not.toBe(original.idempotencyKey);
  expect(retry).toMatchObject({ amount: 25, date: "2026-08-31" });
  await expect(openSession().save(edited)).resolves.toMatchObject({ saved: true });
  expect(api.createFinanceTransaction).toHaveBeenLastCalledWith(retry);
});

it.each(["unknown", "failed"])(
  "offers the last selected date after reopening a changed retry with a %s receipt",
  async (state) => {
    const clock = vi.spyOn(Date, "now").mockReturnValue(Date.parse("2026-08-31T16:00:00Z"));
    const { save } = openSession();
    const edited = { ...transaction, input: { ...transaction.input, amount: 25 } };
    api.createFinanceTransaction.mockRejectedValueOnce(offline).mockRejectedValueOnce(offline);
    await expect(save(transaction)).rejects.toThrow(offline);
    clock.mockReturnValue(Date.parse("2026-09-01T16:00:00Z"));
    const choice = await save(edited);
    await expect(save(edited, chooseRetryDate(choice, "2026-09-01"))).rejects.toThrow(offline);
    const [original, retry] = api.createFinanceTransaction.mock.calls.map(([request]) => request);
    expect(retry).toEqual({ ...original, amount: 25, date: "2026-09-01" });
    clock.mockReturnValue(Date.parse("2026-09-02T16:00:00Z"));
    api.recoverFinanceCreation.mockResolvedValue({ state });
    const reopened = openSession();
    const restored = await reopened.save(edited);
    expect(restored.approval?.dates).toEqual({
      original: "2026-08-31",
      previous: "2026-09-01",
      today: "2026-09-02",
      selected: "",
    });
    expect(api.createFinanceTransaction).toHaveBeenCalledTimes(2);
    await expect(
      reopened.save(edited, chooseRetryDate(restored, "2026-09-01")),
    ).resolves.toMatchObject({ saved: true });
    expect(api.createFinanceTransaction).toHaveBeenLastCalledWith({
      ...retry,
      idempotencyKey:
        state === "failed"
          ? expect.not.stringMatching(original.idempotencyKey)
          : original.idempotencyKey,
    });
  },
);

it("does not offer dates or send date metadata for a changed account after midnight", async () => {
  const clock = vi.spyOn(Date, "now").mockReturnValue(Date.parse("2026-08-31T16:00:00Z"));
  const { save } = openSession();
  api.createFinanceAccount.mockRejectedValueOnce(offline);
  await expect(save(account)).rejects.toThrow(offline);
  clock.mockReturnValue(Date.parse("2026-09-01T16:00:00Z"));
  const changed = await save(corrected);
  expect(changed.approval?.dates).toBeUndefined();
  api.recoverFinanceCreation.mockResolvedValue({ state: "failed" });
  await expect(save(corrected, changed.approval)).resolves.toMatchObject({ saved: true });
  const [first, second] = api.createFinanceAccount.mock.calls.map(([request]) => request);
  expect(second).toEqual({
    ...corrected.input,
    expectedOwnerId: owner,
    idempotencyKey: expect.not.stringMatching(first.idempotencyKey),
  });
});

it("preserves the date while a receipt is pending and requests confirmation again if the selection goes stale", async () => {
  const clock = vi.spyOn(Date, "now").mockReturnValue(Date.parse("2026-08-31T16:00:00Z"));
  const { save } = openSession();
  const edited = { ...transaction, input: { ...transaction.input, amount: 25 } };
  api.createFinanceTransaction.mockRejectedValueOnce(offline);
  await expect(save(transaction)).rejects.toThrow(offline);
  clock.mockReturnValue(Date.parse("2026-09-01T16:00:00Z"));
  const choice = chooseRetryDate(await save(edited), "2026-08-31");
  api.recoverFinanceCreation
    .mockResolvedValueOnce({ state: "pending" })
    .mockResolvedValue({ state: "failed" });
  expect((await save(edited, choice)).approval).toEqual(choice);
  clock.mockReturnValue(Date.parse("2026-09-02T16:00:00Z"));
  const refreshed = await save(edited, choice);
  expect(refreshed.approval?.dates).toEqual({
    original: "2026-08-31",
    today: "2026-09-02",
    selected: "",
  });
  expect(api.createFinanceTransaction).toHaveBeenCalledOnce();
});

it("rejects invalid stored retry-day metadata before any resubmission", async () => {
  api.createFinanceTransaction.mockRejectedValueOnce(offline);
  await expect(openSession().save(transaction)).rejects.toThrow(offline);
  const slot = localStorage.key(0);
  if (!slot) throw new Error("Expected a pending transaction");
  const key = api.createFinanceTransaction.mock.calls[0]?.[0].idempotencyKey;
  for (const retryDay of [null, 1.5, Number.MAX_SAFE_INTEGER, -Number.MAX_SAFE_INTEGER]) {
    localStorage.setItem(slot, JSON.stringify({ key, digest: "ambiguous", retryDay }));
    expect((await openSession().save(transaction)).message).toMatch(/browser storage/);
  }
  expect(api.createFinanceTransaction).toHaveBeenCalledOnce();
  expect(api.recoverFinanceCreation).not.toHaveBeenCalled();
});
