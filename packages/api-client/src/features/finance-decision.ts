import {
  type FinanceInboxCase,
  type FinanceReviewCase,
  type FinanceReviewHistoryItem,
  type FinanceReviewResolution,
  financeReviewResolutionSchema,
  financeReviewUndoUntil,
  idSchema,
  nextDecisionRevision,
  normalizeReplyCommand,
  type ScheduleProposal,
} from "@personal-os/domain";
import type { PersonalOsApiClient } from "../client.js";

export type FinanceDecision = {
  id: string;
  revision: string;
  transaction: NonNullable<FinanceInboxCase["context"]>;
  category: string;
  note?: string | undefined;
  proposal: Extract<FinanceReviewResolution, { categoryId: string }>;
};
type Reader = Pick<PersonalOsApiClient, "getFinanceInbox" | "getFinanceCategories">;
type Writer = Pick<PersonalOsApiClient, "answerFinanceReview" | "getFinanceReviewHistoryItem">;
type Undoer = Pick<PersonalOsApiClient, "undoFinanceReviewAnswer" | "getFinanceReviewHistoryItem">;

export async function readFinanceDecisions(api: Reader): Promise<FinanceDecision[]> {
  const inbox = await api.getFinanceInbox();
  if (inbox.outcome === "failed") throw Error(inbox.communication.headline);
  const candidates = inbox.data.flatMap((item) => {
    const proposal = financeReviewResolutionSchema.safeParse(item.proposedResolution).data;
    if (
      item.status !== "open" ||
      !item.revision ||
      !item.context?.revision ||
      !proposal ||
      !("categoryId" in proposal)
    )
      return [];
    const note =
      item.resolution?.type === "clarify" && typeof item.resolution.clarification === "string"
        ? item.resolution.clarification
        : undefined;
    return [{ id: item.id, revision: item.revision, transaction: item.context, proposal, note }];
  });
  if (!candidates.length) return [];
  const categories = await api.getFinanceCategories();
  return candidates.flatMap((item) => {
    const category = categories.find((entry) => entry.id === item.proposal.categoryId);
    return category ? [{ ...item, category: category.name }] : [];
  });
}

type Side = "accept" | "decline";
export type DecisionOutcome = "applied" | "stale" | "unconfirmed";
export type ScheduleDecisionOutcome = DecisionOutcome | "denied";
/** After a dropped response, history can still prove the exact choice against the owned review. */
export async function applyFinanceDecision(
  api: Writer,
  card: FinanceDecision,
  side: Side,
): Promise<DecisionOutcome> {
  return (await answerFinanceDecision(api, card, side)).outcome;
}

/**
 * Answers a Finance decision and reports whether the server recorded an exact inverse for it.
 * `undoRevision` is present only while the answer can still be undone.
 */
export async function answerFinanceDecision(
  api: Writer,
  card: FinanceDecision,
  side: Side,
): Promise<{ outcome: DecisionOutcome; undoRevision?: string }> {
  const resolution =
    side === "accept"
      ? card.proposal
      : { type: "dismiss" as const, rationale: "Declined the proposed category." };
  const answer = side === "accept" ? `Use ${card.category}` : "Decline category";
  const { outcome, history } = await recordFinanceChoiceWithHistory(
    api,
    card,
    resolution,
    answer,
    side,
  );
  // The server's clock owns the window; the app's ten-second Undo sits well inside it.
  const until = history && outcome === "applied" ? financeReviewUndoUntil(history) : null;
  return until && history?.revision ? { outcome, undoRevision: history.revision } : { outcome };
}

/** One of the stack's undo outcomes (see the app's confirmWithUndo). */
export type DecisionUndoOutcome = "undone" | "changed" | "refused" | "failed";

/**
 * Undoes a recent Finance decision. After a lost response, the case's own history decides
 * whether the undo landed; a refusal leaves the answer in place.
 */
export async function undoFinanceDecision(
  api: Undoer,
  id: string,
  revision: string,
): Promise<DecisionUndoOutcome> {
  let refused = false;
  try {
    await api.undoFinanceReviewAnswer(id, { expectedRevision: revision });
  } catch (error) {
    refused = typeof error === "object" && error !== null && "status" in error;
  }
  try {
    const history = await api.getFinanceReviewHistoryItem(id);
    if (history.status !== "resolved") return "undone";
    if (history.revision !== revision) return "changed";
    return refused ? "refused" : "failed";
  } catch {
    return "failed";
  }
}

type ScheduleCard = {
  workspace: "tasks" | "calendar";
  id: string;
  revision?: string | undefined;
  schedule?: ScheduleProposal;
};

function sameScheduleChoice(card: ScheduleCard, proposal: ScheduleProposal) {
  if (proposal.workspace !== card.workspace) return false;
  if (proposal.id === card.id) return true;
  // Older cached cards may retain the UUID casing supplied before storage.
  return (
    idSchema.safeParse(card.id).success &&
    idSchema.safeParse(proposal.id).success &&
    proposal.id.toLowerCase() === card.id.toLowerCase()
  );
}

// Both writes are bound to the card the person actually saw. A re-read confirms the
// exact transition, but must never retarget an old command to the current revision.
function scheduleVersions(card: ScheduleCard) {
  if (card.schedule && !sameScheduleChoice(card, card.schedule)) return null;
  const displayed = card.schedule ? card.schedule.decisionRevision : card.revision;
  const expected = card.revision ?? "1";
  const answered = nextDecisionRevision(displayed ?? "1", expected);
  return answered ? { expected, answered, legacy: displayed === undefined } : null;
}

function scheduleAccessDenied(error: unknown) {
  return (
    typeof error === "object" &&
    error !== null &&
    "status" in error &&
    (error.status === 401 || error.status === 403)
  );
}

function rejectedScheduleWrite(error: unknown) {
  return (
    typeof error === "object" &&
    error !== null &&
    "status" in error &&
    typeof error.status === "number" &&
    error.status >= 400 &&
    error.status < 500
  );
}

/** Undoes a recent schedule answer, reading the proposal back after a lost response. */
export async function undoScheduleDecision(
  api: Pick<PersonalOsApiClient, "undoScheduleProposal" | "getScheduleProposal">,
  card: ScheduleCard,
): Promise<DecisionUndoOutcome> {
  const versions = scheduleVersions(card);
  if (!versions) return "changed";
  const reopened = nextDecisionRevision(versions.answered, versions.answered);
  if (!reopened) return "changed";
  try {
    await api.undoScheduleProposal(card.workspace, card.id, versions.answered);
  } catch (error) {
    if (rejectedScheduleWrite(error)) return "refused";
  }
  try {
    const fresh = await api.getScheduleProposal(card.workspace, card.id);
    if (!sameScheduleChoice(card, fresh)) return "changed";
    if (fresh.decisionRevision !== undefined || !versions.legacy) {
      if (
        fresh.decisionRevision === reopened &&
        (fresh.status === "pending" ||
          (fresh.status === "stale" && fresh.undoOfRevision === versions.answered))
      )
        return "undone";
      if (fresh.decisionRevision !== versions.answered || fresh.status === "pending")
        return "changed";
    } else if (fresh.status === "pending") return "undone";
    if (fresh.status === "stale") return "changed";
    return "failed";
  } catch {
    return "failed";
  }
}

export async function recordFinanceChoice(
  api: Writer,
  card: Pick<FinanceDecision, "id" | "revision" | "transaction">,
  resolution: FinanceReviewResolution,
  answer: string,
  command: string,
): Promise<DecisionOutcome> {
  return (await recordFinanceChoiceWithHistory(api, card, resolution, answer, command)).outcome;
}

async function recordFinanceChoiceWithHistory(
  api: Writer,
  card: Pick<FinanceDecision, "id" | "revision" | "transaction">,
  resolution: FinanceReviewResolution,
  answer: string,
  command: string,
): Promise<{ outcome: DecisionOutcome; history?: FinanceReviewHistoryItem }> {
  if (!card.transaction.revision) return { outcome: "stale" };
  const idempotencyKey = [
    "decision",
    card.id,
    card.revision,
    card.transaction.revision,
    command,
  ].join(":");
  try {
    await api.answerFinanceReview(card.id, {
      resolution,
      answer,
      expectedRevision: card.revision,
      expectedTransactionRevision: card.transaction.revision,
      idempotencyKey,
    });
  } catch {
    // The action may already have committed. Its own history is authoritative.
  }
  try {
    const history = await api.getFinanceReviewHistoryItem(card.id);
    if (resolution.type !== "clarify" && history.status !== "resolved")
      return {
        outcome:
          (history.revision && history.revision !== card.revision) ||
          (history.context?.revision && history.context.revision !== card.transaction.revision)
            ? "stale"
            : "unconfirmed",
      };
    const saved = history.resolution;
    return saved?.answer === answer &&
      Object.entries(resolution).every(([key, value]) => saved[key] === value)
      ? { outcome: "applied", history }
      : { outcome: "stale" };
  } catch {
    return { outcome: "unconfirmed" };
  }
}

export type FinanceDecisionReply = {
  id: string;
  verb?: "move" | "schedule";
  run: (side: Side) => Promise<ScheduleDecisionOutcome>;
};
export async function answerFinanceDecisionReply(
  text: string,
  captured: Pick<FinanceDecisionReply, "id" | "verb"> | null,
  current: FinanceDecisionReply | null,
) {
  if (!captured) return "unmatched";
  const words = normalizeReplyCommand(text).replace(/,\s*/g, " ").replace(/\s+/g, " ");
  const side =
    /^(?:(?:yes|yeah|yep|sure|ok|okay)(?: (?:accept|apply|use)(?: it| that| this)?)?|accept(?: it)?|apply it|use it|go ahead)$/.test(
      words,
    )
      ? "accept"
      : /^(?:(?:no|nope|nah)(?: decline(?: it)?)?|decline(?: it)?|keep as is)$/.test(words)
        ? "decline"
        : null;
  const match =
    side ??
    (captured.verb &&
    [
      captured.verb,
      `${captured.verb} it`,
      `yeah ${captured.verb} it`,
      `yes ${captured.verb} it`,
    ].includes(words)
      ? "accept"
      : captured.verb && ["keep", "keep it", "keep it as is"].includes(words)
        ? "decline"
        : null);
  if (!match) return "unmatched";
  if (!current || captured.id !== current.id) return "stale";
  return current.run(match);
}
export { applyMailDecision, readMailDecisions } from "./mail-decision.js";
export {
  answerPaycheckQuestion,
  answerPaydayDecision,
  undoPaydayDecision,
} from "./payday-decision.js";
export {
  composeWorkspaceDecisions,
  FINANCE_BATCH_LIMIT,
  groupFinanceDecisions,
  type WorkspaceDecision,
  type WorkspaceDecisionSources,
  workspaceDecisionKey,
} from "./workspace-decisions.js";
export async function applyScheduleDecision(
  api: Pick<PersonalOsApiClient, "answerScheduleProposal" | "getScheduleProposal">,
  card: ScheduleCard,
  side: Side,
): Promise<ScheduleDecisionOutcome> {
  const versions = scheduleVersions(card);
  if (!versions) return "stale";
  try {
    await api.answerScheduleProposal(card.workspace, card.id, side, versions.expected);
  } catch (error) {
    if (scheduleAccessDenied(error)) return "denied";
    if (rejectedScheduleWrite(error)) return "stale";
    // A lost response can still be reconciled against the original card.
  }
  try {
    const fresh = await api.getScheduleProposal(card.workspace, card.id);
    if (!sameScheduleChoice(card, fresh)) return "stale";
    if (fresh.decisionRevision !== undefined || !versions.legacy) {
      const required = fresh.status === "pending" ? versions.expected : versions.answered;
      if (fresh.decisionRevision !== required) return "stale";
    }
    return fresh.status === (side === "accept" ? "accepted" : "declined")
      ? "applied"
      : fresh.status === "pending"
        ? "unconfirmed"
        : "stale";
  } catch (error) {
    return scheduleAccessDenied(error) ? "denied" : "unconfirmed";
  }
}

// A single full personal allocation is the ordinary result of categorization.
// A quick decision must never replace a breakdown or a reimbursement.
export function transactionReviewChoice(review: FinanceReviewCase) {
  const tx = review.transaction;
  const active = tx.allocations?.filter((row) => row.state === "active") ?? [];
  const protectedBreakdown =
    active.length > 1 ||
    active.some(
      (row) =>
        row.treatment !== "personal" ||
        row.amount !== tx.amount ||
        row.categoryId !== tx.categoryId,
    );
  const category = tx.categoryId ? tx.category : review.suggestedCategory?.name;
  const transfer = review.reason === "possible_transfer";
  const categoryReview = [
    "ambiguous_merchant",
    "card_purpose_mismatch",
    "low_confidence",
    "unknown_merchant",
  ].includes(review.reason);
  const requiresContext = protectedBreakdown || (!transfer && !categoryReview);
  return {
    protectedBreakdown,
    requiresContext,
    transfer,
    category: requiresContext ? null : category,
  };
}

export async function applyTransactionReview(
  api: Pick<
    PersonalOsApiClient,
    "resolveFinanceReview" | "getFinanceReviewHistoryItem" | "getFinanceTransaction"
  >,
  review: FinanceReviewCase,
  replacement?: { categoryId: string; direction?: "expense" | "income" | undefined },
) {
  const { transaction: tx } = review;
  const { requiresContext, transfer, category } = transactionReviewChoice(review);
  const categoryId = replacement
    ? replacement.categoryId
    : (tx.categoryId ?? review.suggestedCategory?.id);
  if (
    review.status === "resolved" ||
    requiresContext ||
    (replacement
      ? !categoryId || (transfer && !replacement.direction)
      : !transfer && (!category || !categoryId))
  ) {
    throw Error("Refresh this decision.");
  }
  const action = replacement ? "recategorize" : transfer ? "confirm_transfer" : "approve";
  const matches = (saved: FinanceReviewCase["transaction"]) =>
    saved.id === tx.id &&
    saved.direction === (transfer ? (replacement?.direction ?? "transfer") : tx.direction) &&
    (action === "confirm_transfer" || saved.categoryId === categoryId);
  const result = await api
    .resolveFinanceReview(review.id, {
      action,
      expectedEditRevision: tx.editRevision,
      expectedTransactionUpdatedAt: tx.updatedAt,
      learnMerchant: "never",
      rationale: null,
      ...(replacement ? { categoryId: replacement.categoryId } : {}),
      ...(transfer && replacement?.direction
        ? { nonTransferDirection: replacement.direction }
        : {}),
    })
    .catch(() => null);
  if (result && "applied" in result && result.applied && matches(result.transaction)) {
    return result.transaction;
  }
  // A transport failure is not permission to retry a write. Check the exact owned
  // review and the current transaction, never infer success from queue absence.
  if (result === null) {
    try {
      const history = await api.getFinanceReviewHistoryItem(review.id);
      if (
        !history.archived &&
        history.id === review.id &&
        history.status === "resolved" &&
        history.transactionId === tx.id
      ) {
        const fresh = await api.getFinanceTransaction(tx.id);
        if (
          fresh.outcome === "completed" &&
          fresh.data.updatedAt !== tx.updatedAt &&
          matches(fresh.data)
        )
          return fresh.data;
      }
    } catch {
      // Unavailable or incomplete evidence leaves the decision unconfirmed.
    }
  }
  throw Error("Couldn’t confirm this transaction change.");
}
