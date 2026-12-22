import {
  answerPaydayDecision,
  type DecisionUndoOutcome,
  undoPaydayDecision,
} from "@personal-os/api-client/decisions";
import type { FinancePayday, FinancePaydayDecision } from "@personal-os/domain";
import type { useFinance } from "../finances/data";
import { formatLocalDate, formatMoney } from "../finances/presentation";
import type { DecisionResult, DecisionSide, StackDecision } from "./decision-stack";

type Api = ReturnType<typeof useFinance>["api"];
export type PaydayCard = StackDecision & { payday: FinancePaydayDecision };

export const paydayMoney = (cents: number) => formatMoney(cents / 100, "USD");

/** One card per goal that could use part of the paycheck that arrived. */
export function paydayCards(owner: string | undefined, data: FinancePayday | undefined) {
  const paycheck = data?.paycheck;
  if (!paycheck) return [];
  return data.decisions.map(
    (payday): PaydayCard => ({
      key: JSON.stringify([owner, "payday", payday.id, payday.revision, payday.amountCents]),
      workspace: "finances",
      question: `Hold ${paydayMoney(payday.amountCents)} of this paycheck for ${payday.goalName}?`,
      detail: `${paycheck.name} · ${paydayMoney(paycheck.amountCents)} on ${formatLocalDate(paycheck.receivedDate)}`,
      reason: payday.reason,
      yesLabel: "Hold",
      noLabel: "Not this time",
      payday,
    }),
  );
}

/** Answers one card and offers the server's own inverse. A hold moves no money. */
export async function decidePaydayCard(
  { payday }: Pick<PaydayCard, "payday">,
  side: DecisionSide,
  { api, current, refresh }: { api: Api; current: () => boolean; refresh: () => Promise<unknown> },
): Promise<DecisionResult> {
  const outcome = await answerPaydayDecision(api, payday, side === "yes" ? "accept" : "decline");
  if (!current()) return { outcome: "abandoned" };
  await refresh();
  if (!current()) return { outcome: "abandoned" };
  if (outcome !== "applied") return { outcome };
  return {
    outcome,
    title:
      side === "yes"
        ? `Holding ${paydayMoney(payday.amountCents)} for ${payday.goalName}`
        : `Nothing held for ${payday.goalName}`,
    undo: async (): Promise<DecisionUndoOutcome> => {
      if (!current()) return "refused";
      const undone = await undoPaydayDecision(api, {
        id: payday.id,
        revision: payday.revision + 1,
        to: "open",
      });
      if (current()) await refresh();
      return undone;
    },
  };
}
