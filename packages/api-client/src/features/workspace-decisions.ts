import {
  isPreparedManagedReply,
  type MailRule,
  type ManagedMailDecision,
  type ScheduleProposal,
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

/** Mail replies, Finance categories, Mail rules, Calendar then Tasks; server deferrals excluded. */
export function composeWorkspaceDecisions(sources: WorkspaceDecisionSources): WorkspaceDecision[] {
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
  return rows.filter((card) => !deferred.has(workspaceDecisionKey(card)));
}
