import { expect, it, vi } from "vitest";
import { decidePaydayCard } from "./payday-cards";

const payday = {
  id: "card",
  revision: 0,
  goalName: "Trip",
  amountCents: 5_000,
} as Parameters<typeof decidePaydayCard>[0]["payday"];
const refusal = (status: number) => Object.assign(new Error("no"), { status });
function setup() {
  const api = {
    answerFinancePayday: vi.fn(async () => ({}) as never),
    getFinancePayday: vi.fn(),
    undoFinancePaydayAnswer: vi.fn(async () => ({}) as never),
  };
  const current = vi.fn(() => true);
  const refresh = vi.fn(async () => undefined);
  const decide = (side: "yes" | "no") =>
    decidePaydayCard({ payday }, side, { api: api as never, current, refresh });
  return { api, current, refresh, decide };
}

it("names what was held or skipped, and undoes exactly that answer", async () => {
  const { api, refresh, decide } = setup();
  const yes = await decide("yes");
  expect(yes).toMatchObject({ outcome: "applied", title: "Holding $50.00 for Trip" });
  await expect("undo" in yes && yes.undo?.()).resolves.toBe("undone");
  expect(api.undoFinancePaydayAnswer).toHaveBeenCalledWith({ id: "card", expectedRevision: 1 });
  expect(refresh).toHaveBeenCalledTimes(2);
  await expect(decide("no")).resolves.toMatchObject({ title: "Nothing held for Trip" });
});

it("reports a changed question without offering Undo", async () => {
  const { api, refresh, decide } = setup();
  api.answerFinancePayday.mockRejectedValue(refusal(409));
  await expect(decide("yes")).resolves.toEqual({ outcome: "stale" });
  expect(refresh).toHaveBeenCalledTimes(1);
});

it("says and changes nothing once the person has signed out", async () => {
  const { api, current, refresh, decide } = setup();
  const answered = await decide("yes");
  current.mockReturnValue(false);
  await expect("undo" in answered && answered.undo?.()).resolves.toBe("refused");
  expect(api.undoFinancePaydayAnswer).not.toHaveBeenCalled();
  refresh.mockClear();
  await expect(decide("yes")).resolves.toEqual({ outcome: "abandoned" });
  expect(refresh).not.toHaveBeenCalled();
  current.mockReturnValueOnce(true);
  await expect(decide("yes")).resolves.toEqual({ outcome: "abandoned" });
  expect(refresh).toHaveBeenCalledTimes(1);
});
