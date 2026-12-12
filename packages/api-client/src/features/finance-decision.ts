import {
  type FinanceInboxCase,
  type FinanceReviewResolution,
  financeReviewResolutionSchema,
  normalizeReplyCommand,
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
/** After a dropped response, history can still prove the exact choice against the owned review. */
export async function applyFinanceDecision(
  api: Writer,
  card: FinanceDecision,
  side: Side,
): Promise<DecisionOutcome> {
  const resolution =
    side === "accept"
      ? card.proposal
      : { type: "dismiss" as const, rationale: "Declined the proposed category." };
  const answer = side === "accept" ? `Use ${card.category}` : "Decline category";
  return recordFinanceChoice(api, card, resolution, answer, side);
}

export async function recordFinanceChoice(
  api: Writer,
  card: FinanceDecision,
  resolution: FinanceReviewResolution,
  answer: string,
  command: string,
): Promise<DecisionOutcome> {
  if (!card.transaction.revision) return "stale";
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
      return (history.revision && history.revision !== card.revision) ||
        (history.context?.revision && history.context.revision !== card.transaction.revision)
        ? "stale"
        : "unconfirmed";
    const saved = history.resolution;
    return saved?.answer === answer &&
      Object.entries(resolution).every(([key, value]) => saved[key] === value)
      ? "applied"
      : "stale";
  } catch {
    return "unconfirmed";
  }
}

export type FinanceDecisionReply = {
  id: string;
  verb?: "move" | "schedule" | "keep";
  run: (side: Side) => Promise<DecisionOutcome>;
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
    captured.verb === "keep" && /^(leave it|keep (it )?as is)$/.test(words)
      ? "accept"
      : captured.verb === "keep" && words === "someday"
        ? "decline"
        : (side ??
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
              : null));
  if (!match) return "unmatched";
  if (!current || captured.id !== current.id) return "stale";
  return current.run(match);
}
export { applyMailDecision, readMailDecisions } from "./mail-decision.js";
export {
  composeWorkspaceDecisions,
  type WorkspaceDecision,
  type WorkspaceDecisionSources,
  workspaceDecisionKey,
} from "./workspace-decisions.js";
export async function applyScheduleDecision(
  api: Pick<PersonalOsApiClient, "answerScheduleProposal" | "getScheduleProposal">,
  card: { workspace: "tasks" | "calendar"; id: string },
  side: Side,
): Promise<DecisionOutcome> {
  try {
    await api.answerScheduleProposal(card.workspace, card.id, side);
  } catch {
    /* Read the durable outcome after a lost response. */
  }
  try {
    const fresh = await api.getScheduleProposal(card.workspace, card.id);
    return fresh.status === (side === "accept" ? "accepted" : "declined")
      ? "applied"
      : fresh.status === "pending"
        ? "unconfirmed"
        : "stale";
  } catch {
    return "unconfirmed";
  }
}

/** Answers a Tasks yes/no suggestion and reads back the durable outcome after a lost response. */
export async function applyTaskSuggestion(
  api: Pick<PersonalOsApiClient, "answerTaskSuggestion" | "getTaskSuggestion">,
  card: { id: string },
  side: Side,
): Promise<DecisionOutcome> {
  try {
    await api.answerTaskSuggestion(card.id, side);
  } catch {
    /* Read the durable outcome after a lost response. */
  }
  try {
    const fresh = await api.getTaskSuggestion(card.id);
    return fresh.status === (side === "accept" ? "accepted" : "declined")
      ? "applied"
      : fresh.status === "pending"
        ? "unconfirmed"
        : "stale";
  } catch {
    return "unconfirmed";
  }
}

export { planningMornings, readManualPlan } from "./weekly-plan.js";
