import {
  type Database,
  nativePushDevices,
  type nativePushEvents,
  users,
  workspaceAlertSettings,
  workspaceDecisionCounts,
} from "@personal-os/database";
import {
  type AccessScope,
  type AllWorkspaceAlerts,
  allWorkspaceAlertsSchema,
  type DecisionAlertPace,
  defaultWorkspaceAlerts,
  hasFullAccess,
  type OpenDecisions,
  type WorkspaceAlerts,
  type WorkspaceAlertsUpdate,
  type WorkspaceAppId,
  workspaceAlertsSchema,
  workspaceAppSchema,
} from "@personal-os/domain";
import { and, eq, sql } from "drizzle-orm";
import { AppError } from "../errors.js";
import type { Principal } from "../types.js";
import type { PushDevice } from "./native-push-apps.js";

type Store = Pick<Database, "select" | "insert">;
type Event = Pick<typeof nativePushEvents.$inferSelect, "kind" | "sourceType">;
export type DecisionSource = `${Exclude<WorkspaceAppId, "finances">}_decisions`;

const workspaces = workspaceAppSchema.options;
/** Finances says so itself, for each question its agent asks. */
const decisionSources: ReadonlyMap<string, WorkspaceAppId> = new Map(
  workspaces.flatMap((workspace) =>
    workspace === "finances" ? [] : [[`${workspace}_decisions`, workspace]],
  ),
);
/** The workspace whose waiting decisions an alert is about, or undefined for any other alert. */
export const decisionsWorkspace = (source?: string) => decisionSources.get(source ?? "");

/** Notes comes with the whole account; the others are granted one by one. */
export const workspaceOpen = (
  grants: (typeof users.$inferSelect)["workspaceGrants"],
  workspace: WorkspaceAppId,
) => (workspace === "notes" ? hasFullAccess(grants) : grants.includes(workspace));

/** How long after one alert about a workspace's decisions the next may follow. */
export const DECISION_ALERT_GAP_MS: Readonly<Record<Exclude<DecisionAlertPace, "off">, number>> = {
  soon: 60 * 60_000,
  // Under a day, so tomorrow's alert isn't held until a little later each day.
  daily: 20 * 60 * 60_000,
};

/** The person's choices for every workspace, with the defaults where there is none. */
export async function readWorkspaceAlerts(
  tx: Pick<Store, "select">,
  userId: string,
): Promise<Record<WorkspaceAppId, WorkspaceAlerts>> {
  const rows = await tx
    .select()
    .from(workspaceAlertSettings)
    .where(eq(workspaceAlertSettings.userId, userId));
  return allWorkspaceAlertsSchema.shape.workspaces.parse(
    Object.fromEntries(
      workspaces.map((workspace) => [
        workspace,
        rows.find((row) => row.workspace === workspace) ?? defaultWorkspaceAlerts(workspace),
      ]),
    ),
  );
}

/** Whether the person's choices for its workspace let this alert out. */
export function alertChosen(
  event: Event,
  choices: Readonly<Record<WorkspaceAppId, WorkspaceAlerts>>,
) {
  const asks = decisionsWorkspace(event.sourceType);
  if (asks) return choices[asks].decisions !== "off";
  if (event.sourceType === "event_soon") return choices.calendar.eventMinutes !== null;
  switch (event.sourceType) {
    case "conversation_message":
    case "maintenance_run":
    case "contextual_question":
    case "review_case":
    case "action_review":
      if (event.kind === "attention") return choices.finances.decisions !== "off";
      return event.kind === "reply" ? choices.finances.replies : choices.finances.updates;
    default:
      return true;
  }
}

/** The number for a device's app: nohmi counts them all, a workspace's app its own. */
async function badgeFrom(
  tx: Pick<Store, "select">,
  userId: string,
  app: PushDevice["app"],
  choices: Readonly<Record<WorkspaceAppId, WorkspaceAlerts>>,
): Promise<number | null> {
  const counts = await tx
    .select({
      workspace: workspaceDecisionCounts.workspace,
      count: workspaceDecisionCounts.count,
    })
    .from(workspaceDecisionCounts)
    .where(eq(workspaceDecisionCounts.userId, userId));
  const counted = counts.filter(({ workspace }) => app === "nohmi" || workspace === app);
  // Never counted is unknown, not none, so the icon keeps what it shows.
  if (!counted.length) return null;
  return counted.reduce(
    (sum, { workspace, count }) => sum + (choices[workspace].badge ? count : 0),
    0,
  );
}
export const deviceBadge = async (
  tx: Pick<Store, "select">,
  { userId, app }: Pick<PushDevice, "app" | "userId">,
) => badgeFrom(tx, userId, app, await readWorkspaceAlerts(tx, userId));

/** How many decisions wait in each of these workspaces, as last counted. */
export async function waitingDecisions(
  tx: Pick<Store, "select">,
  userId: string,
  wanted: (workspace: WorkspaceAppId) => boolean,
) {
  const rows = await tx
    .select({
      workspace: workspaceDecisionCounts.workspace,
      count: workspaceDecisionCounts.count,
    })
    .from(workspaceDecisionCounts)
    .where(eq(workspaceDecisionCounts.userId, userId));
  return rows.filter(({ workspace, count }) => count > 0 && wanted(workspace));
}

export function createWorkspaceAlerts(options: {
  db: Database;
  /** Every workspace's open decisions, as its page counts them. */
  openDecisions: (principal: Principal, requestId: string) => Promise<OpenDecisions>;
  /** Notes' own questions, which the decisions above leave out. */
  noteQuestions: (principal: Principal) => Promise<number>;
  now: () => Date;
}) {
  const { db, now } = options;
  const human = (principal: Principal) => {
    if (principal.actorType !== "user")
      throw new AppError("forbidden", "A current human session is required.");
    return principal.userId;
  };

  /** Counts what waits now, and keeps the last count of a workspace that couldn't be read. */
  async function count(userId: string, requestId: string) {
    const [owner] = await db
      .select({ grants: users.workspaceGrants })
      .from(users)
      .where(eq(users.id, userId));
    if (!owner) throw new AppError("not_found", "Account not found.");
    const granted = workspaces.filter((workspace) => workspaceOpen(owner.grants, workspace));
    const principal: Principal = {
      actorId: userId,
      actorType: "user",
      scopes: new Set(granted.map((workspace) => `${workspace}:read` as AccessScope)),
      userId,
    };
    const [open, notes] = await Promise.all([
      options.openDecisions(principal, requestId),
      granted.includes("notes")
        ? options.noteQuestions(principal).catch(() => null)
        : Promise.resolve(null),
    ]);
    const found = new Map<WorkspaceAppId, number>();
    for (const { workspace, coverage, count: waiting } of open.workspaces)
      if (coverage === "covered") found.set(workspace, waiting);
    if (notes !== null) found.set("notes", notes);
    return found;
  }

  /**
   * Keeps the counts. With `seen`, the person has that app open, so nothing in it is news. Returns
   * the workspaces with decisions the person doesn't know of and may be told about now.
   */
  async function record(
    userId: string,
    found: ReadonlyMap<WorkspaceAppId, number>,
    seen: PushDevice["app"] | null,
  ): Promise<DecisionSource[]> {
    return db.transaction(async (tx) => {
      const at = now();
      const choices = await readWorkspaceAlerts(tx, userId);
      const rows = await tx
        .select()
        .from(workspaceDecisionCounts)
        .where(eq(workspaceDecisionCounts.userId, userId))
        .for("update");
      const news: DecisionSource[] = [];
      for (const [workspace, waiting] of found) {
        const before = rows.find((row) => row.workspace === workspace);
        const pace = choices[workspace].decisions;
        // What already waited when counting began, or while alerts were off, is never news.
        const settled =
          !before ||
          workspace === "finances" ||
          pace === "off" ||
          seen === "nohmi" ||
          seen === workspace;
        const known = settled ? waiting : Math.min(before.known, waiting);
        const tell =
          !settled &&
          waiting > known &&
          (!before.alertedAt ||
            at.getTime() - before.alertedAt.getTime() >= DECISION_ALERT_GAP_MS[pace]);
        if (tell) news.push(`${workspace}_decisions` as DecisionSource);
        const next = {
          count: waiting,
          known: tell ? waiting : known,
          alertedAt: tell ? at : (before?.alertedAt ?? null),
          updatedAt: at,
        };
        await tx
          .insert(workspaceDecisionCounts)
          .values({ userId, workspace, ...next })
          .onConflictDoUpdate({
            target: [workspaceDecisionCounts.userId, workspaceDecisionCounts.workspace],
            set: next,
          });
      }
      return news;
    });
  }

  return {
    async list(principal: Principal): Promise<AllWorkspaceAlerts> {
      return { workspaces: await readWorkspaceAlerts(db, human(principal)) };
    },
    async update(
      principal: Principal,
      workspace: WorkspaceAppId,
      input: WorkspaceAlertsUpdate,
    ): Promise<WorkspaceAlerts> {
      const userId = human(principal);
      return db.transaction(async (tx) => {
        // Two switches tapped at once must not undo each other.
        await tx.execute(
          sql`SELECT pg_advisory_xact_lock(hashtextextended(${`workspace-alerts:${userId}`}, 0))`,
        );
        const next = workspaceAlertsSchema.parse({
          ...(await readWorkspaceAlerts(tx, userId))[workspace],
          ...input,
        });
        await tx
          .insert(workspaceAlertSettings)
          .values({ userId, workspace, ...next })
          .onConflictDoUpdate({
            target: [workspaceAlertSettings.userId, workspaceAlertSettings.workspace],
            set: { ...next, updatedAt: now() },
          });
        return next;
      });
    },
    /** The number for the app that asks. It is open, so its person has seen what waits. */
    async badge(
      principal: Principal,
      input: { installationId: string; app?: WorkspaceAppId | undefined },
      requestId: string,
    ) {
      const userId = human(principal);
      const app = input.app ?? ("nohmi" as const);
      await record(userId, await count(userId, requestId), app);
      const badge = (await deviceBadge(db, { userId, app })) ?? 0;
      await db
        .update(nativePushDevices)
        .set({ badge })
        .where(
          and(
            eq(nativePushDevices.installationId, input.installationId),
            eq(nativePushDevices.userId, userId),
            eq(nativePushDevices.app, app),
          ),
        );
      return { badge };
    },
    /** Counts one person's decisions and returns what to alert about. */
    async check(userId: string, requestId: string) {
      return record(userId, await count(userId, requestId), null);
    },
  };
}
export type WorkspaceAlertsService = ReturnType<typeof createWorkspaceAlerts>;
