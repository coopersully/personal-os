import {
  isPreparedManagedReply,
  type MailRule,
  type ManagedMailDecision,
  type ScheduleProposal,
  scheduleActBy,
  type WorkspaceDecisionRef,
} from "@personal-os/domain";
import type { FinanceDecision } from "./finance-decision.js";

/**
 * One pending decision in the manager queue. Every client composes the same domain-owned
 * sources in the same order, so the count and the first card agree across clients.
 */
export type WorkspaceDecision = WorkspaceDecisionRef &
  (
    | { workspace: "mail"; managed: ManagedMailDecision }
    | { workspace: "mail"; rule: MailRule }
    | { workspace: "finances"; review: FinanceDecision }
    | { workspace: "tasks" | "calendar"; schedule: ScheduleProposal }
  );

export type WorkspaceDecisionSources = {
  managed?: readonly ManagedMailDecision[] | undefined;
  finance?: readonly FinanceDecision[] | undefined;
  rules?: readonly MailRule[] | undefined;
  calendar?: readonly ScheduleProposal[] | undefined;
  tasks?: readonly ScheduleProposal[] | undefined;
  deferred?: readonly WorkspaceDecisionRef[] | undefined;
};

export function workspaceDecisionKey(card: WorkspaceDecisionRef | WorkspaceDecision) {
  if ("managed" in card) return `mail-decision:${card.id}@${card.revision}`;
  return [card.workspace, card.id, card.revision].join(":");
}

const SOON_MS = 24 * 60 * 60_000;

/** When this choice stops being useful, if that is within a day; otherwise it can wait. */
function closesAt(card: WorkspaceDecision, now: Date): number {
  const value =
    "schedule" in card
      ? scheduleActBy(card.schedule, now)
      : "managed" in card
        ? card.managed.deadlineAt
        : null;
  const at = value ? Date.parse(value) : Number.NaN;
  return at > now.getTime() && at - now.getTime() <= SOON_MS ? at : Number.POSITIVE_INFINITY;
}

/**
 * Choices that close within a day come first, soonest first. The rest keep one fixed order: Mail
 * replies, Finance categories, Mail rules, Calendar, then Tasks. Server deferrals are excluded.
 */
export function composeWorkspaceDecisions(
  sources: WorkspaceDecisionSources,
  now: Date = new Date(),
): WorkspaceDecision[] {
  const deferred = new Set((sources.deferred ?? []).map(workspaceDecisionKey));
  const rows: WorkspaceDecision[] = [
    ...(sources.managed ?? [])
      // A prepared reply belongs in Mail's explicit review, outside the answer queue.
      .filter((managed) => managed.state === "open" && !isPreparedManagedReply(managed))
      .map((managed) => ({
        workspace: "mail" as const,
        id: managed.threadId,
        revision: String(managed.version),
        managed,
      })),
    ...(sources.finance ?? []).map((review) => ({
      workspace: "finances" as const,
      id: review.id,
      revision: review.revision,
      review,
    })),
    ...(sources.rules ?? []).map((rule) => ({
      workspace: "mail" as const,
      id: rule.id,
      revision: String(rule.version),
      rule,
    })),
    ...[...(sources.calendar ?? []), ...(sources.tasks ?? [])].map((schedule) => ({
      workspace: schedule.workspace,
      id: schedule.id,
      // Pre-versioned reads only had day-based deferrals for the initial revision.
      revision: schedule.decisionRevision ?? "1",
      schedule,
    })),
  ];
  return rows
    .filter((card) => !deferred.has(workspaceDecisionKey(card)))
    .map((card) => ({ card, at: closesAt(card, now) }))
    .sort((left, right) => (left.at === right.at ? 0 : left.at < right.at ? -1 : 1))
    .map(({ card }) => card);
}
