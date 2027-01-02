import {
  accessTokens,
  auditEvents,
  automationHostSchedules,
  type Database,
  financeHostInstructionReceipts,
  workspaceMaintenanceRuns,
} from "@personal-os/database";
import {
  type AgentOverview,
  type AgentOverviewAgent,
  type AgentOverviewStep,
  type AutomationHostSchedule,
  automationHostOwner,
  routineActivityPattern,
  type WorkspaceAgentKey,
} from "@personal-os/domain";
import { and, desc, eq, gte, inArray, max, sql } from "drizzle-orm";
import { getAccountEntitlements } from "../auth/account-entitlements.js";
import { calendarAgentSteps } from "../calendar/agent-instructions.js";
import { readFinanceAgentStepOverlay } from "../finance/agent-steps-service.js";
import { describeFinanceAgentSteps } from "../finance/automation-prompts.js";
import { notesAgentSteps } from "../notes/agent-instructions.js";
import { tasksAgentSteps } from "../tasks/agent-instructions.js";
import { activeHostConnectionGrant } from "./automation-host-grant.js";
import { summarizeAgentRuns, visibleAgents } from "./overview.js";
import { readAgentProgress } from "./setup-service.js";

const maxWindowMs = 48 * 60 * 60_000;
// Far above two days of five hourly agents; it only bounds an unusual bulk change.
const activityLimit = 5_000;
const agentHosts: Record<string, WorkspaceAgentKey> = {
  mail_host: "mail",
  tasks_host: "tasks",
  calendar_host: "calendar",
  notes_host: "notes",
  coordinator_host: "coordinator",
};

/** Mail's and the coordinator's instructions are plain paragraphs; these name them in order. */
export const agentStepTitles = {
  mail: [
    "Answer the Mail channel",
    "Read what matters to you first",
    "Check that Mail is up to date",
    "Read the whole conversation before deciding",
    "Save what needs you, with its reason",
    "Offer a reminder, task or event when it isn’t a reply",
    "Sum up each email before you open it",
    "Write replies in your voice",
    "Say what the inbox needs in a sentence",
    "File the rest in your lists",
  ],
  coordinator: [
    "Leave each workspace to its own agent",
    "Read every workspace first",
    "Put Today in order",
    "Say what your day is in a sentence",
    "Keep one stack of decisions",
    "Prepare your week on Sunday",
    "Look at how the workspaces are going once a week",
    "Pass requests to the right agent",
    "Report only what changed",
  ],
} as const;

const named = (titles: readonly string[]): AgentOverviewStep[] =>
  titles.map((title, index) => ({
    id: `step-${index + 1}`,
    title,
    owner: "nohmi",
    enabled: true,
  }));

const stateOf = (schedule: AutomationHostSchedule | undefined, authorized: boolean) => {
  if (!schedule || !authorized) return "off" as const;
  if (schedule.state === "active") return "on" as const;
  if (schedule.state === "paused") return "paused" as const;
  return schedule.state === "setup_pending" ? ("setup" as const) : ("off" as const);
};
const stateOrder: AgentOverviewAgent["state"][] = ["on", "paused", "setup", "off"];

/** Read-only view of what each agent did, from the records its runs already leave. */
export function createAgentOverviewService(db: Database, now: () => Date) {
  return {
    async read(userId: string, requestedSince: string): Promise<AgentOverview> {
      // Only the agents of workspaces the account can open, as granted right now.
      const visible = visibleAgents((await getAccountEntitlements(db, userId))?.workspaces ?? []);
      const asOf = now();
      const since = new Date(
        Math.max(asOf.getTime() - maxWindowMs, new Date(requestedSince).getTime()),
      );
      const [hosts, receipts, lastReceipts, activity, maintenance, overlay, progress] =
        await Promise.all([
          db
            .select({
              id: automationHostSchedules.id,
              connectionId: automationHostSchedules.authorizationConnectionId,
              schedule: automationHostSchedules.schedule,
              authorized: sql<boolean>`EXISTS (${db
                .select({ id: accessTokens.id })
                .from(accessTokens)
                .where(
                  and(
                    eq(accessTokens.userId, automationHostSchedules.userId),
                    eq(
                      accessTokens.authorizationConnectionId,
                      automationHostSchedules.authorizationConnectionId,
                    ),
                    activeHostConnectionGrant(asOf),
                  ),
                )})`,
            })
            .from(automationHostSchedules)
            .where(eq(automationHostSchedules.userId, userId))
            .orderBy(desc(automationHostSchedules.createdAt)),
          db
            .select({
              id: financeHostInstructionReceipts.id,
              at: financeHostInstructionReceipts.servedAt,
            })
            .from(financeHostInstructionReceipts)
            .where(
              and(
                eq(financeHostInstructionReceipts.userId, userId),
                gte(financeHostInstructionReceipts.servedAt, since),
              ),
            ),
          db
            .select({
              scheduleId: financeHostInstructionReceipts.scheduleId,
              at: max(financeHostInstructionReceipts.servedAt),
            })
            .from(financeHostInstructionReceipts)
            .where(eq(financeHostInstructionReceipts.userId, userId))
            .groupBy(financeHostInstructionReceipts.scheduleId),
          db
            .select({
              id: auditEvents.id,
              action: auditEvents.action,
              entityType: auditEvents.entityType,
              actorId: auditEvents.actorId,
              at: auditEvents.createdAt,
            })
            .from(auditEvents)
            .where(
              and(
                eq(auditEvents.userId, userId),
                eq(auditEvents.actorType, "agent"),
                gte(auditEvents.createdAt, since),
                sql`(${auditEvents.action} LIKE '%.host.instructions_loaded' OR ${auditEvents.action} !~ ${routineActivityPattern})`,
              ),
            )
            .orderBy(desc(auditEvents.createdAt))
            .limit(activityLimit),
          db
            .select({
              id: workspaceMaintenanceRuns.id,
              scheduleId: workspaceMaintenanceRuns.automationScheduleId,
              status: workspaceMaintenanceRuns.status,
              at: workspaceMaintenanceRuns.createdAt,
            })
            .from(workspaceMaintenanceRuns)
            .where(
              and(
                eq(workspaceMaintenanceRuns.userId, userId),
                gte(workspaceMaintenanceRuns.createdAt, since),
              ),
            ),
          readFinanceAgentStepOverlay(db, userId),
          readAgentProgress(db, userId, asOf, visible),
        ]);

      const owned = hosts.flatMap((host) => {
        const agent = automationHostOwner(host.schedule);
        return agent && agent !== "texting" ? [{ ...host, agent }] : [];
      });
      const agentBySchedule = new Map(owned.map((host) => [host.id, host.agent]));
      const actorIds = [
        ...new Set(activity.flatMap((event) => (event.actorId ? [event.actorId] : []))),
      ];
      const tokens = actorIds.length
        ? await db
            .select({
              id: sql<string>`${accessTokens.id}::text`,
              connectionId: accessTokens.authorizationConnectionId,
            })
            .from(accessTokens)
            .where(
              and(
                eq(accessTokens.userId, userId),
                inArray(sql`${accessTokens.id}::text`, actorIds),
              ),
            )
        : [];
      const connectionByActor = new Map(tokens.map((token) => [token.id, token.connectionId]));
      // nohmi's own upkeep steps act as the owner or a named steward, not through a connection.
      const internalActor = (actorId: string | null) =>
        actorId === userId || actorId?.endsWith("-steward");

      const { runs, changes } = summarizeAgentRuns({
        visible,
        loads: [
          ...receipts.map((receipt) => ({ ...receipt, agent: "finances" as const })),
          ...activity.flatMap((event) => {
            const agent = agentHosts[event.entityType];
            return agent && event.action.endsWith(".instructions_loaded")
              ? [{ id: event.id, agent, at: event.at }]
              : [];
          }),
        ],
        maintenance: maintenance.flatMap((run) => {
          const agent = run.scheduleId && agentBySchedule.get(run.scheduleId);
          return agent
            ? [{ id: run.id, agent, at: run.at, failed: run.status.startsWith("failed") }]
            : [];
        }),
        activity: activity.map((event) => {
          const connection = event.actorId && connectionByActor.get(event.actorId);
          return {
            action: event.action,
            at: event.at,
            connectionAgents: internalActor(event.actorId)
              ? null
              : owned.flatMap((host) => (host.connectionId === connection ? [host.agent] : [])),
          };
        }),
      });

      const receiptAt = new Map(lastReceipts.map((row) => [row.scheduleId, row.at]));
      const steps: Record<WorkspaceAgentKey, AgentOverviewStep[]> = {
        finances: describeFinanceAgentSteps(overlay.overlay).map((step) => ({
          id: step.id,
          title: step.title,
          owner: step.kind === "added" || step.reworded ? "yours" : "nohmi",
          enabled: step.enabled,
        })),
        mail: named(agentStepTitles.mail),
        tasks: tasksAgentSteps.map(({ id, title }) => ({
          id,
          title,
          owner: "nohmi",
          enabled: true,
        })),
        calendar: calendarAgentSteps.map(({ id, title }) => ({
          id,
          title,
          owner: "nohmi",
          enabled: true,
        })),
        notes: notesAgentSteps.map(({ id, title }) => ({
          id,
          title,
          owner: "nohmi",
          enabled: true,
        })),
        coordinator: named(agentStepTitles.coordinator),
      };
      return {
        since: since.toISOString(),
        asOf: asOf.toISOString(),
        runs,
        agents: visible.map((agent) => {
          const own = owned.filter((host) => host.agent === agent);
          const [host] = own.toSorted(
            (a, b) =>
              stateOrder.indexOf(stateOf(a.schedule, a.authorized)) -
              stateOrder.indexOf(stateOf(b.schedule, b.authorized)),
          );
          const state = stateOf(host?.schedule, host?.authorized ?? false);
          const last = own
            .flatMap(({ id, schedule }) => [
              receiptAt.get(id)?.toISOString() ?? "",
              schedule.lastObservedAt ? new Date(schedule.lastObservedAt).toISOString() : "",
            ])
            .concat(runs.filter((run) => run.agent === agent).map((run) => run.at))
            .sort()
            .at(-1);
          const setup = progress.pending.find((row) => row.agent === agent);
          const run = progress.lastRuns.find((row) => row.agent === agent);
          return {
            agent,
            state,
            pending: setup
              ? {
                  surface: setup.hostSurface,
                  trigger: setup.trigger,
                  requestedAt: setup.requestedAt.toISOString(),
                }
              : null,
            lastRun: run
              ? {
                  startedAt: run.startedAt.toISOString(),
                  finishedAt: run.finishedAt?.toISOString() ?? null,
                  outcome: run.outcome,
                  summary: run.summary,
                }
              : null,
            surface: state === "off" ? null : (host?.schedule.hostSurface ?? null),
            trigger: state === "off" ? null : (host?.schedule.trigger ?? null),
            lastRunAt: last || null,
            nextRunAt: state === "on" ? (host?.schedule.nextExpectedAt ?? null) : null,
            steps: steps[agent],
            changes: changes[agent],
          };
        }),
      };
    },
  };
}
