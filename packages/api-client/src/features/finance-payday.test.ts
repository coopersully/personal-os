import type { FinancePayday } from "@personal-os/domain";
import { createFinancePaydayApi } from "./finance-payday.js";

const id = "11111111-1111-4111-8111-111111111111";
const payday: FinancePayday = {
  asOf: "2026-12-11",
  state: "waiting",
  unavailableReason: null,
  paycheck: null,
  nextPayday: "2026-12-25",
  billsBeforePaydayCents: 0,
  billsBeforePaydayCount: 0,
  safeToSpendCents: 10_000,
  heldCents: 0,
  decisions: [],
  holds: [],
  settled: [],
};

it("reads payday and sends each answer to its own route", async () => {
  const request = vi.fn(async () => ({ payday }));
  const api = createFinancePaydayApi(request as never);
  await expect(api.getFinancePayday()).resolves.toEqual(payday);
  expect(request).toHaveBeenLastCalledWith("/v1/finances/payday");
  const change = { id, expectedRevision: 1 };
  const answer = { id, expectedRevision: 0, answer: "hold" as const, amountCents: 5_000 };
  await api.answerFinancePayday(answer);
  await api.markFinancePaydayMoved(change);
  await api.undoFinancePaydayAnswer(change);
  await api.undoFinancePaydayCorrection(change);
  expect(request.mock.calls.slice(1)).toEqual([
    ["/v1/finances/payday/answer", { method: "POST", body: JSON.stringify(answer) }],
    ["/v1/finances/payday/moved", { method: "POST", body: JSON.stringify(change) }],
    ["/v1/finances/payday/undo", { method: "POST", body: JSON.stringify(change) }],
    ["/v1/finances/payday/schedule/undo", { method: "POST", body: JSON.stringify(change) }],
  ]);
});

it("refuses a malformed payday instead of showing it", async () => {
  const api = createFinancePaydayApi((async () => ({ payday: { state: "ready" } })) as never);
  await expect(api.getFinancePayday()).rejects.toThrow();
});
