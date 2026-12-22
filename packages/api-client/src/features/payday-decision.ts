import type { FinancePayday, FinancePaydayDecision } from "@personal-os/domain";
import type { PersonalOsApiClient } from "../client.js";
import type { DecisionUndoOutcome, ScheduleDecisionOutcome } from "./finance-decision.js";

type Side = "accept" | "decline";
type Choice = { id: string; revision: number };
type Writer = Pick<PersonalOsApiClient, "answerFinancePayday" | "getFinancePayday">;
type Undoer = Pick<PersonalOsApiClient, "undoFinancePaydayAnswer" | "getFinancePayday">;

const status = (error: unknown) =>
  typeof error === "object" && error !== null && "status" in error ? Number(error.status) : null;

/** Whether a read shows exactly the answer that was sent, one revision after the card. */
function shows(payday: FinancePayday, card: Choice, side: Side) {
  const rows: Choice[] =
    side === "accept" ? payday.holds : payday.settled.filter((row) => row.status === "declined");
  return rows.some((row) => row.id === card.id && row.revision === card.revision + 1);
}

/** Answers one payday question. After a lost response, a fresh read decides whether it landed. */
export async function answerPaydayDecision(
  api: Writer,
  card: Pick<FinancePaydayDecision, "id" | "revision" | "amountCents">,
  side: Side,
): Promise<ScheduleDecisionOutcome> {
  try {
    await api.answerFinancePayday({
      id: card.id,
      expectedRevision: card.revision,
      amountCents: card.amountCents,
      answer: side === "accept" ? "hold" : "skip",
    });
    return "applied";
  } catch (error) {
    const code = status(error);
    if (code === 401 || code === 403) return "denied";
    if (code && code >= 400 && code < 500) return "stale";
  }
  try {
    const payday = await api.getFinancePayday();
    if (shows(payday, card, side)) return "applied";
    return payday.decisions.some((row) => row.id === card.id && row.revision === card.revision)
      ? "unconfirmed"
      : "stale";
  } catch {
    return "unconfirmed";
  }
}

/** Takes back the answer recorded at `revision`, one of the stack's undo outcomes. */
export async function undoPaydayDecision(
  api: Undoer,
  choice: Choice,
): Promise<DecisionUndoOutcome> {
  try {
    await api.undoFinancePaydayAnswer({ id: choice.id, expectedRevision: choice.revision });
    return "undone";
  } catch (error) {
    const code = status(error);
    if (code === 409) return "changed";
    if (code && code >= 400 && code < 500) return "refused";
  }
  try {
    const { decisions, holds, settled } = await api.getFinancePayday();
    const row = [...decisions, ...holds, ...settled].find(({ id }) => id === choice.id);
    if (!row || row.revision === choice.revision) return "failed";
    return row.revision === choice.revision + 1 ? "undone" : "changed";
  } catch {
    return "failed";
  }
}
