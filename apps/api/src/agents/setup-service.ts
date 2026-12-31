import {
  accessTokens,
  agentAccountConnections,
  agentAccounts,
  agentRuns,
  agentSetups,
  auditEvents,
  automationHostSchedules,
  type Database,
  oauthClients,
  users,
  workspaceChatMessages,
} from "@personal-os/database";
import {
  type AccessScope,
  type AgentSetupPlans,
  type AgentSetupRequest,
  type AutomationHostSurface,
  type AutomationHostTrigger,
  agentCadenceTrigger,
  agentSetupRequest,
  agentTaskNames,
  type FinishAgentRunInput,
  type FinishAgentRunResult,
  type FinishAgentSetupInput,
  type FinishAgentSetupResult,
  type HostedAgentKey,
  hostedAgentKeys,
  type PostAgentMessageInput,
  type PostAgentMessageResult,
  type RequestAgentSetupInput,
  type StartAgentRunResult,
  type WorkspaceAgentKey,
} from "@personal-os/domain";
import { and, count, desc, eq, gte, inArray, isNull, ne, sql } from "drizzle-orm";
import { auditValues } from "../audit.js";
import { getAccountEntitlements } from "../auth/account-entitlements.js";
import { withheldScopeText } from "../auth/google-agent-access.js";
import { lockOAuthGrant } from "../auth/oauth-grant-lock.js";
import { AppError } from "../errors.js";
import type { Principal } from "../types.js";
import { activeHostConnectionGrant } from "./automation-host-grant.js";
import { visibleAgents } from "./overview.js";
import {
  type ActiveSchedule,
  type createWorkspaceAgentHostService,
  nextExpected,
  type PlaceWorkspaceAgentInput,
  taskId,
} from "./workspace-agent-host-service.js";
import { workspaceChat } from "./workspace-chat.js";

const hour = 60 * 60_000;
const day = 24 * hour;
/** A request nobody finished is dropped, so an old one can't turn an agent on much later. */
const pendingMs = 7 * day;
/** Sources can arrive in nohmi after the time on them, so each run rereads a little. */
const overlapMs = 2 * hour;
const firstLookBackMs = 3 * day;
const longestLookBackMs = 14 * day;
const dailyPosts = 10;

/** What turning an agent on adds to the person's existing connection. Everything else it needs
 * was granted when they connected. */
const grantedByTurningOn: Partial<Record<HostedAgentKey, readonly AccessScope[]>> = {
  coordinator: ["today:read", "today:delegate", "today:publish", "automations:read"],
  notes: ["notes:read", "notes:write"],
};
/** Where a run reads from: the last one that finished, else where the first one started. */
export function readFrom(
  at: Date,
  finished: Date | undefined,
  first: Date | undefined,
  lookBack: { first: number; longest: number },
) {
  const from = finished
    ? finished.getTime() - overlapMs
    : (first?.getTime() ?? at.getTime() - lookBack.first);
  return new Date(Math.max(from, at.getTime() - lookBack.longest));
}
export const appNames: Record<AutomationHostSurface, string> = {
  claude_code_routine: "Claude",
  codex_desktop: "Codex",
};
const label = (agent: HostedAgentKey) => agentTaskNames[agent].replace("nohmi ", "");

type WorkspaceHosts = ReturnType<typeof createWorkspaceAgentHostService>;
/** How each agent keeps its one active schedule. */
export type AgentHost = {
  scopes: readonly AccessScope[];
  active(userId: string): Promise<{ schedule: ActiveSchedule; authorized: boolean }[]>;
  place(
    principal: Principal,
    input: PlaceWorkspaceAgentInput,
    requestId: string,
  ): Promise<ActiveSchedule>;
  end(principal: Principal, schedule: ActiveSchedule, requestId: string): Promise<unknown>;
  load(
    principal: Principal,
    schedule: ActiveSchedule,
    requestId: string,
  ): Promise<{ instructions: string; channels?: unknown }>;
  asHost: WorkspaceHosts["asHost"];
};

export function workspaceAgentHost(
  hosts: WorkspaceHosts,
  scopes: readonly AccessScope[],
  now: () => Date,
): AgentHost {
  return {
    scopes,
    asHost: hosts.asHost,
    active: hosts.active,
    place: hosts.place,
    end: (principal, schedule, requestId) =>
      hosts.cancel(principal, schedule.id, schedule.version, requestId, true),
    load: (principal, { id, version, trigger }, requestId) =>
      hosts.load(
        principal,
        {
          scheduleId: id,
          expectedVersion: version,
          ...(trigger.type === "recurring" ? { nextExpectedAt: nextExpected(trigger, now()) } : {}),
        },
        requestId,
      ),
  };
}

/** The scheduled task's whole prompt. The rest is served fresh at the start of every run. */
export function scheduledAgentPrompt(agent: HostedAgentKey) {
  return `This is a scheduled run of my nohmi ${label(agent)} agent. Using the nohmi connector, call start_agent_run with agent ${agent} and follow the instructions it returns. When you are done, call finish_agent_run with what changed. If nohmi can't be reached or start_agent_run fails, stop and say so; never work from memory. Never send a message to anyone from this run.`;
}

export function cronOf(trigger: AutomationHostTrigger) {
  if (trigger.type !== "scheduled") return null;
  const minutes = new Set(trigger.localTimes.map((time) => Number(time.slice(3))));
  if (minutes.size !== 1) return null;
  const hours = trigger.localTimes.map((time) => Number(time.slice(0, 2)));
  return `${[...minutes][0]} ${hours.length === 24 ? "*" : hours.join(",")} ${trigger.monthDay ?? "*"} * ${trigger.weekdays?.join(",") ?? "*"}`;
}

const setupSteps = [
  "Do this for each plan that isn't blocked. Tell the person about a blocked one in its own words.",
  "Create one scheduled task in this app, named taskName, at the trigger's times in its time zone (cron says the same thing), with prompt as its entire prompt and the nohmi connector available to it. If existingTaskId is set, or a task with that name already exists, update that one instead of adding another. If this app shows a card to confirm the schedule, ask the person to tap Schedule and wait until they have.",
  "Only once the scheduled task exists, call finish_agent_setup with the agent, the hostSurface and the task's own ID if this app shows one. If this app can't create a scheduled task here, say so plainly and don't call it.",
  "Then do the first run now, in this chat: call start_agent_run for that agent and follow it through finish_agent_run. If this app asks to allow a nohmi tool, ask the person to choose Always allow, because a scheduled run can't wait for an answer.",
  "Finish by telling the person in a sentence or two what is on, when it runs next and what the first run did.",
];

const reportStep = (runId: string, since: string) =>
  `This run is ${runId}. Wherever these instructions say since your last run, read everything from ${since} on. It reaches back past any run that stopped early, so you may see things already handled; nohmi keeps repeats from being added twice. If a list has more pages, read them all. When you are done, call finish_agent_run with this runId, outcome changed, nothing or failed, and one plain sentence for the person about what you did. Report failed if you couldn't read or finish everything, so the next run covers it again.`;

const offInstructions = (agent: HostedAgentKey, why: string) =>
  `${why} Do nothing else in this run. Tell the person that ${label(agent)} didn't run and that they can delete this scheduled task, or turn ${label(agent)} on again in nohmi under Agents.`;

export function createAgentSetupService({
  db,
  now,
  hosts,
}: {
  db: Database;
  now: () => Date;
  hosts: Record<HostedAgentKey, AgentHost>;
}) {
  function owner(principal: Principal) {
    if (principal.actorType !== "user" || principal.actorId !== principal.userId)
      throw new AppError("forbidden", "Only you can turn an agent on or off.");
    return principal.userId;
  }
  function connection(principal: Principal) {
    if (principal.actorType !== "agent" || !principal.authorizationConnectionId)
      throw new AppError("forbidden", "Use an authenticated agent connection.");
    return principal.authorizationConnectionId;
  }
  /** An account sets up and runs only the agents of its own workspaces. */
  async function allowed(userId: string) {
    const visible = visibleAgents((await getAccountEntitlements(db, userId))?.workspaces ?? []);
    return hostedAgentKeys.filter((agent) => visible.includes(agent));
  }
  async function allow(userId: string, agents: readonly HostedAgentKey[]) {
    const visible = await allowed(userId);
    if (agents.some((agent) => !visible.includes(agent)))
      throw new AppError("forbidden", "This agent isn’t part of your account.");
  }
  const own = (userId: string, agent: HostedAgentKey) =>
    and(eq(agentSetups.userId, userId), eq(agentSetups.agent, agent));
  async function pendingSetups(userId: string) {
    return db
      .select()
      .from(agentSetups)
      .where(
        and(
          eq(agentSetups.userId, userId),
          gte(agentSetups.requestedAt, new Date(now().getTime() - pendingMs)),
        ),
      );
  }
  const missing = (principal: Principal, agent: HostedAgentKey) =>
    hosts[agent].scopes.filter((scope) => !principal.scopes.has(scope));
  const blockedText = (
    principal: Principal,
    agent: HostedAgentKey,
    scopes: readonly AccessScope[],
  ) =>
    scopes.map((scope) => withheldScopeText(principal, scope)).find(Boolean) ??
    `This connection can't run ${label(agent)} yet. It still needs ${scopes.join(", ")}. In nohmi, open Agents and tap Turn on for ${label(agent)} again. If that doesn't add them, reconnect nohmi in this app and allow every permission it lists.`;
  async function current(principal: Principal, agent: HostedAgentKey) {
    const connectionId = connection(principal);
    const rows = await hosts[agent].active(principal.userId);
    return {
      rows,
      mine: rows.find(
        (row) => row.authorized && row.schedule.tenantAuthorizationConnectionId === connectionId,
      )?.schedule,
    };
  }

  /**
   * The signed-in person turning an agent on is the consent for the few permissions that no
   * connection asks for up front. They go only to that app's own live connections, which must
   * already hold everything else the agent needs.
   */
  async function grant(
    principal: Principal,
    agents: readonly HostedAgentKey[],
    surface: AutomationHostSurface,
    requestId: string,
  ) {
    const platform = surface === "codex_desktop" ? "codex" : "claude";
    await db.transaction(async (tx) => {
      // The same gate a token refresh takes, so a new token can't miss the added permissions.
      const grants = await tx
        .selectDistinct({ clientId: accessTokens.clientId, resource: accessTokens.audience })
        .from(accessTokens)
        .where(and(eq(accessTokens.userId, principal.userId), activeHostConnectionGrant(now())))
        .orderBy(accessTokens.clientId, accessTokens.audience);
      for (const { clientId, resource } of grants)
        if (clientId && resource) await lockOAuthGrant(tx, principal.userId, clientId, resource);
      const tokens = await tx
        .select({
          id: accessTokens.id,
          connectionId: accessTokens.authorizationConnectionId,
          scopes: accessTokens.scopes,
        })
        .from(accessTokens)
        .where(
          and(
            eq(accessTokens.userId, principal.userId),
            activeHostConnectionGrant(now()),
            sql`(EXISTS (${tx
              .select({ id: oauthClients.id })
              .from(oauthClients)
              .where(
                and(
                  eq(oauthClients.id, accessTokens.clientId),
                  sql`${oauthClients.name} ILIKE ${`%${platform}%`}`,
                ),
              )}) OR EXISTS (${tx
              .select({ id: agentAccounts.id })
              .from(agentAccountConnections)
              .innerJoin(
                agentAccounts,
                eq(agentAccounts.id, agentAccountConnections.agentAccountId),
              )
              .where(
                and(
                  eq(agentAccountConnections.userId, accessTokens.userId),
                  eq(
                    agentAccountConnections.authorizationConnectionId,
                    accessTokens.authorizationConnectionId,
                  ),
                  eq(agentAccounts.platform, platform),
                ),
              )}))`,
          ),
        )
        .orderBy(accessTokens.id)
        .for("update", { of: accessTokens });
      for (const token of tokens) {
        const added = [
          ...new Set(
            agents.flatMap((agent) => {
              const extra = grantedByTurningOn[agent] ?? [];
              const needed = hosts[agent].scopes.filter((scope) => !token.scopes.includes(scope));
              return needed.every((scope) => extra.includes(scope)) ? needed : [];
            }),
          ),
        ];
        if (!added.length) continue;
        await tx
          .update(accessTokens)
          .set({ scopes: [...token.scopes, ...added] })
          .where(eq(accessTokens.id, token.id));
        await tx.insert(auditEvents).values(
          auditValues({
            principal,
            requestId,
            action: "agent_connection.permissions_added",
            entityType: "agent_connection",
            entityId: token.connectionId,
            before: null,
            after: { added, agents },
          }),
        );
      }
    });
  }

  return {
    /** The person tapped Turn on. Nothing runs until their app finishes the setup. */
    async request(
      principal: Principal,
      { agents, hostSurface, cadence }: RequestAgentSetupInput,
      requestId: string,
    ): Promise<AgentSetupRequest> {
      const userId = owner(principal);
      await allow(userId, agents);
      const [person] = await db
        .select({ timeZone: users.planningTimezone })
        .from(users)
        .where(eq(users.id, userId));
      if (!person) throw new AppError("not_found", "Account unavailable.");
      await grant(principal, agents, hostSurface, requestId);
      for (const agent of agents) {
        const values = {
          hostSurface,
          trigger: agentCadenceTrigger(agent, cadence, hostSurface, person.timeZone),
          requestedAt: now(),
        };
        await db
          .insert(agentSetups)
          .values({ userId, agent, ...values })
          .onConflictDoUpdate({ target: [agentSetups.userId, agentSetups.agent], set: values });
      }
      return { request: agentSetupRequest(agents) };
    },
    async cancelRequest(principal: Principal, agent: HostedAgentKey) {
      const userId = owner(principal);
      await db.delete(agentSetups).where(own(userId, agent));
    },
    async turnOff(principal: Principal, agent: HostedAgentKey, requestId: string) {
      const userId = owner(principal);
      await allow(userId, [agent]);
      for (const { schedule } of await hosts[agent].active(userId))
        await hosts[agent].end(principal, schedule, requestId);
      await db.delete(agentSetups).where(own(userId, agent));
    },

    /** Everything the agent's app needs to create the scheduled tasks. Reading changes nothing. */
    async plans(principal: Principal, only?: HostedAgentKey): Promise<AgentSetupPlans> {
      const { userId } = principal;
      connection(principal);
      if (only) await allow(userId, [only]);
      const visible = await allowed(userId);
      const pending = (await pendingSetups(userId)).filter(({ agent }) => visible.includes(agent));
      const agents = only ? [only] : visible.filter((key) => pending.some((p) => p.agent === key));
      if (!agents.length)
        return {
          plans: [],
          steps: [
            `Nothing is waiting to be set up. Ask the person which agent to turn on (${visible.map(label).join(", ")}), then call get_agent_setup with that agent.`,
          ],
        };
      const [person] = await db
        .select({ timeZone: users.planningTimezone })
        .from(users)
        .where(eq(users.id, userId));
      const plans = [];
      for (const agent of agents) {
        const asked = pending.find((row) => row.agent === agent);
        const { rows } = await current(principal, agent);
        const saved = rows[0]?.schedule;
        const surface = asked?.hostSurface ?? saved?.hostSurface ?? "claude_code_routine";
        const trigger =
          asked?.trigger ??
          saved?.trigger ??
          agentCadenceTrigger(agent, "hourly", surface, person?.timeZone ?? "UTC");
        const lacking = missing(principal, agent);
        plans.push({
          agent,
          state: rows.some(({ authorized }) => authorized) ? ("on" as const) : ("off" as const),
          blocked: lacking.length ? blockedText(principal, agent, lacking) : null,
          taskName: agentTaskNames[agent],
          surface,
          trigger,
          cron: cronOf(trigger),
          prompt: scheduledAgentPrompt(agent),
          existingTaskId: saved?.hostSurface === surface ? taskId(saved.hostAutomationId) : null,
        });
      }
      return { plans, steps: setupSteps };
    },
    /** The app created the scheduled task, so the agent is on from here. */
    async finishSetup(
      principal: Principal,
      { agent, hostSurface, hostAutomationId }: FinishAgentSetupInput,
      requestId: string,
    ): Promise<FinishAgentSetupResult> {
      const { userId } = principal;
      connection(principal);
      await allow(userId, [agent]);
      const lacking = missing(principal, agent);
      if (lacking.length) throw new AppError("forbidden", blockedText(principal, agent, lacking));
      const { plans } = await this.plans(principal, agent);
      const asked = plans[0];
      if (!asked) throw new AppError("not_found", "This agent isn’t part of your account.");
      if (asked.surface !== hostSurface)
        throw new AppError(
          "conflict",
          `The person chose ${appNames[asked.surface]} for ${label(agent)}. Set it up there, or ask them to pick ${appNames[hostSurface]} in nohmi.`,
        );
      const schedule = await hosts[agent].place(
        principal,
        { hostSurface, trigger: asked.trigger, hostAutomationId },
        requestId,
      );
      await db.delete(agentSetups).where(own(userId, agent));
      return {
        agent,
        state: "on",
        nextExpectedAt: schedule.nextExpectedAt,
        next: `${label(agent)} is on. Do its first run now: call start_agent_run with agent ${agent}.`,
      };
    },

    async startRun(
      principal: Principal,
      agent: HostedAgentKey,
      requestId: string,
    ): Promise<StartAgentRunResult> {
      const { userId } = principal;
      await allow(userId, [agent]);
      const { rows, mine } = await current(principal, agent);
      let schedule = mine;
      if (!schedule) {
        if (rows.some(({ authorized }) => authorized))
          return {
            state: "off",
            instructions: offInstructions(
              agent,
              `${label(agent)} runs from another connection to nohmi, so this scheduled task is a leftover.`,
            ),
          };
        // The person reconnected nohmi, and the schedule still points at the old connection. It was
        // never turned off, so the same scheduled task carries on.
        const lost = rows[0]?.schedule;
        if (!lost) {
          const asked = (await pendingSetups(userId)).some((row) => row.agent === agent);
          return {
            state: "off",
            // A task left over from before can't take the place of the one the person just asked for.
            instructions: asked
              ? `${label(agent)} isn't set up yet. If you just created its scheduled task in this chat, call finish_agent_setup and then start_agent_run again. Otherwise this scheduled task is from before: do nothing else in this run, and tell the person to finish the setup they started in nohmi.`
              : offInstructions(agent, `${label(agent)} is turned off in nohmi.`),
          };
        }
        const lacking = missing(principal, agent);
        if (lacking.length) throw new AppError("forbidden", blockedText(principal, agent, lacking));
        schedule = await hosts[agent].place(
          principal,
          { hostSurface: lost.hostSurface, trigger: lost.trigger },
          requestId,
        );
      }
      const startedAt = now();
      const { instructions, channels } = await hosts[agent].load(principal, schedule, requestId);
      const [last] = await db
        .select({ startedAt: agentRuns.startedAt })
        .from(agentRuns)
        .where(
          and(
            eq(agentRuns.userId, userId),
            eq(agentRuns.agent, agent),
            ne(agentRuns.outcome, "failed"),
          ),
        )
        .orderBy(desc(agentRuns.startedAt))
        .limit(1);
      // Until one run has finished, every run starts where the first one did.
      const [first] = last
        ? []
        : await db
            .select({ since: agentRuns.since })
            .from(agentRuns)
            .where(and(eq(agentRuns.userId, userId), eq(agentRuns.agent, agent)))
            .orderBy(agentRuns.since)
            .limit(1);
      const since = readFrom(startedAt, last?.startedAt, first?.since, {
        first: firstLookBackMs,
        longest: longestLookBackMs,
      });
      const [run] = await db
        .insert(agentRuns)
        .values({ userId, agent, scheduleId: schedule.id, startedAt, since })
        .returning({ id: agentRuns.id });
      if (!run) throw new AppError("internal_error", "The run could not be recorded.");
      return {
        state: "on",
        runId: run.id,
        scheduleId: schedule.id,
        expectedVersion: schedule.version,
        startedAt: startedAt.toISOString(),
        since: since.toISOString(),
        instructions: `${reportStep(run.id, since.toISOString())}\n\nPass scheduleId ${schedule.id} and expectedVersion ${schedule.version} wherever a tool asks for this agent's host.\n\n${instructions}`,
        ...(channels === undefined ? {} : { channels }),
      };
    },
    async finishRun(
      principal: Principal,
      { runId, outcome, summary }: FinishAgentRunInput,
    ): Promise<FinishAgentRunResult> {
      const connectionId = connection(principal);
      return db.transaction(async (tx) => {
        const [run] = await tx
          .select({ run: agentRuns })
          .from(agentRuns)
          .innerJoin(
            automationHostSchedules,
            and(
              eq(automationHostSchedules.id, agentRuns.scheduleId),
              eq(automationHostSchedules.userId, agentRuns.userId),
            ),
          )
          .where(
            and(
              eq(agentRuns.id, runId),
              eq(agentRuns.userId, principal.userId),
              eq(automationHostSchedules.authorizationConnectionId, connectionId),
            ),
          )
          .for("update", { of: agentRuns });
        if (!run) throw new AppError("not_found", "This run wasn’t started on this connection.");
        if (run.run.finishedAt) {
          if (run.run.outcome !== outcome || run.run.summary !== summary)
            throw new AppError("conflict", "This run already reported a different result.");
          return { runId, finishedAt: run.run.finishedAt.toISOString() };
        }
        const finishedAt = now();
        await tx
          .update(agentRuns)
          .set({ finishedAt, outcome, summary })
          .where(and(eq(agentRuns.id, runId), isNull(agentRuns.finishedAt)));
        return { runId, finishedAt: finishedAt.toISOString() };
      });
    },
    /** An agent's own message in its channel, such as a question. It never sends a push. */
    async postMessage(
      principal: Principal,
      { agent, key, text }: PostAgentMessageInput,
    ): Promise<PostAgentMessageResult> {
      const { mine } = await current(principal, agent);
      if (!mine) throw new AppError("forbidden", `${label(agent)} isn’t on for this connection.`);
      return hosts[agent].asHost(
        principal,
        { scheduleId: mine.id, expectedVersion: mine.version },
        async (tx) => {
          const idempotencyKey = `agent:${key}`;
          // Runs reread the same things and may word a question differently. The first one stands.
          const [saved] = await tx
            .select({ id: workspaceChatMessages.id })
            .from(workspaceChatMessages)
            .where(
              and(
                eq(workspaceChatMessages.userId, principal.userId),
                eq(workspaceChatMessages.workspace, agent),
                eq(workspaceChatMessages.idempotencyKey, idempotencyKey),
              ),
            );
          if (saved) return { id: saved.id, created: false };
          const [recent] = await tx
            .select({ total: count() })
            .from(workspaceChatMessages)
            .where(
              and(
                eq(workspaceChatMessages.userId, principal.userId),
                eq(workspaceChatMessages.workspace, agent),
                sql`${workspaceChatMessages.idempotencyKey} LIKE 'agent:%'`,
                gte(workspaceChatMessages.createdAt, new Date(now().getTime() - day)),
              ),
            );
          if ((recent?.total ?? 0) >= dailyPosts)
            throw new AppError(
              "conflict",
              `${label(agent)} has posted ${dailyPosts} messages in a day. Put the rest in finish_agent_run.`,
            );
          return workspaceChat(tx, principal.userId, agent).post({
            text,
            idempotencyKey,
            recordRefs: [],
          });
        },
      );
    },
  };
}

/** What the Agents page adds for each agent: a setup in progress and how the last run went. */
export async function readAgentProgress(
  db: Database,
  userId: string,
  at: Date,
  agents: readonly WorkspaceAgentKey[],
) {
  const hosted = hostedAgentKeys.filter((agent) => agents.includes(agent));
  if (!hosted.length) return { pending: [], lastRuns: [] };
  const [pending, lastRuns] = await Promise.all([
    db
      .select()
      .from(agentSetups)
      .where(
        and(
          eq(agentSetups.userId, userId),
          gte(agentSetups.requestedAt, new Date(at.getTime() - pendingMs)),
        ),
      ),
    db
      .selectDistinctOn([agentRuns.agent])
      .from(agentRuns)
      .where(and(eq(agentRuns.userId, userId), inArray(agentRuns.agent, hosted)))
      .orderBy(agentRuns.agent, desc(agentRuns.startedAt)),
  ]);
  return { pending, lastRuns };
}
