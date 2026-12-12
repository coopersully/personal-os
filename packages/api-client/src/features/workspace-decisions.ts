import type {
  MailRule,
  ManagedMailDecision,
  ScheduleProposal,
  TaskSuggestion,
  WorkspaceDecisionRef,
} from "@personal-os/domain";
import type { FinanceDecision } from "./finance-decision.js";

/**
 * One pending decision in the manager queue. Every client composes the same domain-owned
 * sources in the same order, so the count and the first card agree across clients.
 */
export type WorkspaceDecision = WorkspaceDecisionRef &
  (
    | { workspace: "tasks"; suggestion: TaskSuggestion }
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
  suggestions?: readonly TaskSuggestion[] | undefined;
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
      .filter((managed) => managed.state === "open")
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
      revision: "1",
      schedule,
    })),
    ...(sources.suggestions ?? []).map((suggestion) => ({
      workspace: "tasks" as const,
      id: suggestion.id,
      revision: "1",
      suggestion,
    })),
  ];
  return rows.filter((card) => !deferred.has(workspaceDecisionKey(card)));
}
