import type { FinancePayday, FinancePaydayDecision } from "@personal-os/domain";
import type { PersonalOsApiClient } from "../client.js";
import type { DecisionUndoOutcome, ScheduleDecisionOutcome } from "./finance-decision.js";

type Side = "accept" | "decline";
type Choice = { id: string; revision: number };
type Card = Pick<FinancePaydayDecision, "id" | "revision" | "amountCents">;
type Writer = Pick<PersonalOsApiClient, "answerFinancePayday" | "getFinancePayday">;
type Undoer = Pick<PersonalOsApiClient, "undoFinancePaydayAnswer" | "getFinancePayday">;

const status = (error: unknown) =>
  typeof error === "object" && error !== null && "status" in error ? Number(error.status) : null;

/** Whether a read shows exactly the answer that was sent, one revision after the card. */
function shows(payday: FinancePayday, card: Card, side: Side) {
  const rows: Card[] =
    side === "accept" ? payday.holds : payday.settled.filter((row) => row.status === "declined");
  return rows.some(
    (row) =>
      row.id === card.id &&
      row.revision === card.revision + 1 &&
      row.amountCents === card.amountCents,
  );
}

/** Answers one payday question. After a lost response, a fresh read decides whether it landed. */
export async function answerPaydayDecision(
  api: Writer,
  card: Card,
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

/**
 * Says whether a detected deposit is the person's paycheck. After a lost response, the deposit's
 * own status decides whether the answer landed.
 */
export async function answerPaycheckQuestion(
  api: Pick<PersonalOsApiClient, "updateFinanceIncomeStream" | "listFinanceIncomeStreams">,
  paycheck: { incomeStreamId: string; revision: number },
  isPay: boolean,
): Promise<ScheduleDecisionOutcome> {
  const answer = isPay ? "active" : "paused";
  try {
    const result = await api.updateFinanceIncomeStream(paycheck.incomeStreamId, {
      expectedRevision: paycheck.revision,
      status: answer,
    });
    const stream = "result" in result ? result.result : result;
    return stream && stream.status === answer ? "applied" : "unconfirmed";
  } catch (error) {
    const code = status(error);
    if (code === 401 || code === 403) return "denied";
    if (code && code >= 400 && code < 500) return "stale";
  }
  try {
    const stream = (await api.listFinanceIncomeStreams()).find(
      (row) => row.id === paycheck.incomeStreamId,
    );
    if (stream?.revision === paycheck.revision) return "unconfirmed";
    return stream?.revision === paycheck.revision + 1 && stream.status === answer
      ? "applied"
      : "stale";
  } catch {
    return "unconfirmed";
  }
}

/** Says whether a changed deposit is the person's new usual pay or a one-off. */
export async function answerChangedPaycheck(
  api: Pick<PersonalOsApiClient, "updateFinanceIncomeStream">,
  changed: NonNullable<FinancePayday["changedPaycheck"]>,
  newUsual: boolean,
): Promise<ScheduleDecisionOutcome> {
  try {
    await api.updateFinanceIncomeStream(changed.incomeStreamId, {
      expectedRevision: changed.revision,
      status: "active",
      paycheck: { transactionId: changed.transactionId, newUsual },
    });
    return "applied";
  } catch (error) {
    const code = status(error);
    if (code === 401 || code === 403) return "denied";
    if (code && code >= 400 && code < 500) return "stale";
  }
  // A lost response can't say which answer landed, so the page shows what is there now.
  return "unconfirmed";
}

/**
 * Takes back the answer recorded at `revision`. `to` is what that leaves: an open question after a
 * hold or a skip, a hold after "I moved it". A lost response only counts when a read shows it.
 */
export async function undoPaydayDecision(
  api: Undoer,
  choice: Choice & { to: "open" | "held" },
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
    const left: Choice[] = choice.to === "open" ? decisions : holds;
    return row.revision === choice.revision + 1 && left.some(({ id }) => id === choice.id)
      ? "undone"
      : "changed";
  } catch {
    return "failed";
  }
}
