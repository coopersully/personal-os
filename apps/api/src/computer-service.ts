import {
  accessTokens,
  auditEvents,
  computerAccess,
  computerActions,
  computerAnswers,
  computerDays,
  computerEvents,
  computerPairings,
  computers,
  type Database,
  oauthClients,
  users,
} from "@personal-os/database";
import {
  type AnswerComputerQuestionInput,
  type AskableComputer,
  aboutComputer,
  actionResult,
  type Computer,
  type ComputerAction,
  type ComputerActionKind,
  type ComputerEvent,
  type ComputerOrder,
  type ComputerOverview,
  type ComputerPairing,
  type ComputerReport,
  type ComputerReportReply,
  computerPairingMs,
  computerQuestion,
  computerRoom,
  createTaskInputSchema,
  type ICloudNames,
  type ICloudReading,
  type ICloudResult,
  type ICloudWork,
  isComputerOn,
  localDateAt,
  localDateToIso,
  type PairComputerInput,
  type RunComputerActionInput,
  type SetComputerAccessInput,
  theComputer,
  type UpdateComputerInput,
} from "@personal-os/domain";
import { and, asc, desc, eq, gte, inArray, isNull, lt, notInArray, sql } from "drizzle-orm";
import { auditValues } from "./audit.js";
import { activeHostConnectionGrant } from "./automation-host-grant.js";
import { endComputerAccess, withdrawComputerActions } from "./computer-access.js";
import { lockConnectionGrants } from "./connection-access-service.js";
import { AppError } from "./errors.js";
import { generateToken, hashToken } from "./security.js";
import type { createTaskService } from "./task-service.js";
import type { Principal } from "./types.js";

type Context = { principal: Principal; requestId: string };
type Tx = Parameters<Parameters<Database["transaction"]>[0]>[0];
type Row = typeof computers.$inferSelect;
type ActionRow = typeof computerActions.$inferSelect;

const minute = 60_000;
const day = 24 * 60 * minute;
const most = 12;
const mostPairings = 10;
/** As many as one report may carry results for, so a computer can always answer for all of them. */
const mostOrders = 10;
const open = ["asked", "waiting", "running"] as const;

/** How long each step may take before nohmi says it didn't happen. */
const limits = {
  asked: day,
  waiting: 3 * minute,
  running: {
    wake: 3 * minute,
    restart_nohmi: 10 * minute,
    restart: 15 * minute,
    clear: 15 * minute,
  },
} as const;

function lateReason(action: ActionRow, runner: string | undefined) {
  if (action.status === "asked") return "Nobody answered in a day.";
  if (action.status === "waiting")
    return `${runner ? aboutComputer(runner) : "The computer"} didn’t pick it up.`;
  return {
    wake: "Tried for 3 minutes.",
    restart_nohmi: "It didn’t say it came back.",
    restart: "It hasn’t come back yet.",
    clear: "It stopped before saying it was done.",
  }[action.kind];
}

const inUser = (userId: string) => eq(computers.userId, userId);
/** "MacBook 2", when there is a "MacBook" already. */
function freeName(name: string, taken: readonly Row[]) {
  const used = new Set(taken.map((row) => row.name));
  let free = name;
  for (let next = 2; used.has(free); next += 1) free = `${name.slice(0, 36)} ${next}`;
  return free;
}
const actionAudit = (row: ActionRow) => ({
  kind: row.kind,
  status: row.status,
  label: row.label,
  bytes: row.bytes,
});

export function createComputerService({
  apiBaseUrl,
  db,
  icloud,
  now,
  tasks,
}: {
  apiBaseUrl: string;
  db: Database;
  /** Where a Mac's iCloud reading goes, and what it is asked to do with iCloud Drive. */
  icloud?: {
    read: (userId: string, computer: string, reading: ICloudReading) => Promise<unknown>;
    saveNames: (mac: { id: string; userId: string }, page: ICloudNames) => Promise<void>;
    work: (
      mac: { id: string; userId: string },
      able: boolean,
      results: readonly ICloudResult[],
    ) => Promise<ICloudWork>;
  };
  now: () => Date;
  tasks: Pick<ReturnType<typeof createTaskService>, "create">;
}) {
  /** Every write about one person's computers takes turns, so two reports can't race an answer. */
  const lock = (tx: Tx, userId: string) =>
    tx.execute(sql`SELECT pg_advisory_xact_lock(hashtextextended(${`computers:${userId}`}, 0))`);

  function person(principal: Principal) {
    if (principal.actorType !== "user" || principal.actorId !== principal.userId)
      throw new AppError("forbidden", "Only you can do this, in nohmi.");
  }

  async function owned(tx: Tx | Database, userId: string, id: string): Promise<Row> {
    const [row] = await tx
      .select()
      .from(computers)
      .where(and(inUser(userId), eq(computers.id, id)))
      .limit(1);
    if (!row) throw new AppError("not_found", "This computer is no longer in nohmi.");
    return row;
  }

  /** Always in the same order, so the computer that is said to send a wake-up is the one that does. */
  const everyone = (tx: Tx, userId: string) =>
    tx
      .select()
      .from(computers)
      .where(inUser(userId))
      .orderBy(desc(computers.alwaysOn), asc(computers.createdAt), asc(computers.id));

  /** Closes what took too long. It runs on every read and report, so nothing stays "Waking…". */
  async function settle(tx: Tx, userId: string) {
    const at = now();
    const rows = await tx
      .select({ action: computerActions, runner: computers.name })
      .from(computerActions)
      .innerJoin(computers, eq(computers.id, computerActions.runnerId))
      .where(and(inUser(userId), inArray(computerActions.status, [...open])));
    for (const { action, runner } of rows) {
      const since =
        action.status === "asked"
          ? action.askedAt
          : action.status === "waiting"
            ? (action.allowedAt ?? action.askedAt)
            : (action.startedAt ?? action.askedAt);
      const limit =
        action.status === "asked"
          ? limits.asked
          : action.status === "waiting"
            ? limits.waiting
            : limits.running[action.kind];
      if (at.getTime() - since.getTime() < limit) continue;
      await tx
        .update(computerActions)
        .set({
          status: action.status === "asked" ? "declined" : "failed",
          reason: lateReason(action, runner),
          finishedAt: at,
        })
        .where(and(eq(computerActions.id, action.id), eq(computerActions.status, action.status)));
    }
  }

  const finish = (tx: Tx, id: string, values: Partial<ActionRow> & Pick<ActionRow, "status">) =>
    tx
      .update(computerActions)
      .set({ ...values, finishedAt: now() })
      .where(and(eq(computerActions.id, id), eq(computerActions.status, "running")));

  /** An always-on computer that is on and can send a wake-up to another one. */
  const waker = (all: readonly Row[], target: Row) =>
    target.wake.length
      ? all.find(
          (row) =>
            row.id !== target.id &&
            row.alwaysOn &&
            row.can.includes("wake") &&
            isComputerOn(row.lastSeenAt, now()),
        )
      : undefined;
  function possible(all: readonly Row[], row: Row): ComputerActionKind[] {
    if (!isComputerOn(row.lastSeenAt, now())) return waker(all, row) ? ["wake"] : [];
    return row.can.filter((kind) => kind !== "wake" && (kind !== "clear" || !!row.cleanup));
  }

  const shownAction = (row: ActionRow): ComputerAction => ({
    id: row.id,
    computerId: row.computerId,
    kind: row.kind,
    status: row.status,
    askedBy: row.askedBy,
    label: row.label,
    bytes: row.bytes,
    reason: row.reason,
    askedAt: row.askedAt.toISOString(),
    finishedAt: row.finishedAt?.toISOString() ?? null,
  });

  async function timeZoneOf(tx: Tx | Database, userId: string) {
    const [user] = await tx
      .select({ timeZone: users.planningTimezone })
      .from(users)
      .where(eq(users.id, userId))
      .limit(1);
    return user?.timeZone ?? "UTC";
  }

  async function overview(principal: Principal): Promise<ComputerOverview> {
    const { userId, actorType, authorizationConnectionId } = principal;
    const at = now();
    return db.transaction(async (tx) => {
      await lock(tx, userId);
      await settle(tx, userId);
      const timeZone = await timeZoneOf(tx, userId);
      const today = localDateToIso(localDateAt(at, timeZone));
      const all = await everyone(tx, userId);
      const ids = all.map(({ id }) => id);
      if (!ids.length) return { computers: [], question: null, lately: [], asOf: at.toISOString() };
      const access = await tx
        .select()
        .from(computerAccess)
        .where(inArray(computerAccess.computerId, ids));
      const visible =
        actorType === "user"
          ? all
          : all.filter((row) =>
              access.some(
                (grant) =>
                  grant.computerId === row.id && grant.connectionId === authorizationConnectionId,
              ),
            );
      const days = await tx
        .select()
        .from(computerDays)
        .where(
          and(
            inArray(computerDays.computerId, ids),
            gte(computerDays.day, new Date(at.getTime() - 31 * day).toISOString().slice(0, 10)),
          ),
        )
        .orderBy(asc(computerDays.day));
      const actions = await tx
        .select()
        .from(computerActions)
        .where(
          and(
            inArray(computerActions.computerId, ids),
            gte(computerActions.askedAt, new Date(at.getTime() - 14 * day)),
          ),
        )
        .orderBy(desc(computerActions.askedAt))
        .limit(100);
      const shown = visible.map((row): AskableComputer => {
        const own = days
          .filter(({ computerId }) => computerId === row.id)
          .map(({ day: date, usedBytes, totalBytes }) => ({ day: date, usedBytes, totalBytes }));
        const on = isComputerOn(row.lastSeenAt, at);
        const seen = row.lastSeenAt ? localDateToIso(localDateAt(row.lastSeenAt, timeZone)) : today;
        // The newest of each kind, unless an older one is still open.
        const latest = new Map<ComputerActionKind, ActionRow>();
        for (const action of actions)
          if (
            action.computerId === row.id &&
            (!latest.has(action.kind) || open.some((status) => status === action.status))
          )
            latest.set(action.kind, action);
        return {
          id: row.id,
          name: row.name,
          platform: row.platform,
          kind: row.kind,
          alwaysOn: row.alwaysOn,
          on,
          lastSeenAt: row.lastSeenAt?.toISOString() ?? null,
          reading: row.reading,
          room: row.reading && computerRoom(row.reading.disk, own, on ? today : seen),
          storage: row.storage,
          cleanup: row.cleanup,
          can: possible(all, row),
          wokenBy: waker(all, row)?.name ?? null,
          days: own.slice(-30),
          actions: [...latest.values()].map(shownAction),
          access:
            actorType === "user"
              ? access
                  .filter(({ computerId }) => computerId === row.id)
                  .map(({ connectionId, level }) => ({ connectionId, level }))
              : [],
          updateSince: row.updateSince?.toISOString() ?? null,
        };
      });
      const answers = await tx
        .select()
        .from(computerAnswers)
        .where(inArray(computerAnswers.computerId, ids));
      const events = await tx
        .select()
        .from(computerEvents)
        .where(inArray(computerEvents.computerId, ids))
        .orderBy(desc(computerEvents.at))
        .limit(40);
      const nameOf = new Map(visible.map(({ id, name }) => [id, name]));
      const lately = [
        ...actions.flatMap((action): ComputerEvent[] => {
          const name = nameOf.get(action.computerId);
          const title = name && actionResult(action, name);
          if (!title || !action.finishedAt) return [];
          return [
            {
              id: action.id,
              computerId: action.computerId,
              kind: "action",
              title,
              detail:
                action.status === "failed"
                  ? action.reason
                  : action.askedBy
                    ? `For ${action.askedBy}`
                    : "You said yes",
              at: action.finishedAt.toISOString(),
            },
          ];
        }),
        ...events.flatMap((event): ComputerEvent[] => {
          const name = nameOf.get(event.computerId);
          if (!name) return [];
          const it = aboutComputer(name);
          return [
            {
              id: event.id,
              computerId: event.computerId,
              kind: event.kind,
              title: {
                added: `${it} was added`,
                update: `${it} was updated`,
                restart: `${it} started up again`,
              }[event.kind],
              detail: event.detail,
              at: event.at.toISOString(),
            },
          ];
        }),
      ]
        .sort((a, b) => b.at.localeCompare(a.at))
        .slice(0, 6);
      return {
        computers: shown.map(({ updateSince: _since, ...computer }): Computer => computer),
        question:
          actorType === "user"
            ? computerQuestion(
                shown,
                answers.map(({ questionId, answeredAt }) => ({ id: questionId, at: answeredAt })),
                at,
                today,
              )
            : null,
        lately,
        asOf: at.toISOString(),
      };
    });
  }

  async function appName(tx: Tx, principal: Principal) {
    if (principal.actorType === "user") return null;
    const [token] = await tx
      .select({ name: accessTokens.name, client: oauthClients.name })
      .from(accessTokens)
      .leftJoin(oauthClients, eq(oauthClients.id, accessTokens.clientId))
      .where(
        and(
          eq(accessTokens.userId, principal.userId),
          eq(
            accessTokens.authorizationConnectionId,
            principal.authorizationConnectionId ?? principal.actorId,
          ),
        ),
      )
      .orderBy(desc(accessTokens.createdAt))
      .limit(1);
    return token ? (token.client ?? token.name) : "An app";
  }

  async function begin(
    tx: Tx,
    { principal, requestId }: Context,
    computerId: string,
    input: RunComputerActionInput,
  ) {
    const { userId } = principal;
    const agent = principal.actorType !== "user";
    const target = await owned(tx, userId, computerId);
    const it = theComputer(target.name);
    if (agent) {
      const [grant] = await tx
        .select({ level: computerAccess.level })
        .from(computerAccess)
        .where(
          and(
            eq(computerAccess.computerId, computerId),
            eq(
              computerAccess.connectionId,
              principal.authorizationConnectionId ?? principal.actorId,
            ),
          ),
        )
        .limit(1);
      // An app that can't see a computer isn't told that it exists.
      if (!grant) throw new AppError("not_found", "This computer is no longer in nohmi.");
      if (grant.level !== "run")
        throw new AppError(
          "forbidden",
          `This app may look at ${it} but not run anything. The person can change that in nohmi, in Settings, Devices.`,
        );
    }
    const [current] = await tx
      .select()
      .from(computerActions)
      .where(
        and(
          eq(computerActions.computerId, computerId),
          eq(computerActions.kind, input.kind),
          inArray(computerActions.status, [...open]),
        ),
      )
      .limit(1);
    const allowed = agent && input.kind !== "wake" ? null : now();
    if (current) {
      // Asking twice is one request. The person starting it themselves is a yes to the app's ask.
      if (current.status !== "asked" || !allowed || current.digest !== (input.digest ?? null)) {
        if (input.kind === "clear" && current.digest !== input.digest)
          throw new AppError("conflict", "Another list of files is already being cleared.");
        return current;
      }
    }
    if (agent && !current) {
      const [refused] = await tx
        .select({ id: computerActions.id })
        .from(computerActions)
        .where(
          and(
            eq(computerActions.computerId, computerId),
            eq(computerActions.kind, input.kind),
            eq(computerActions.status, "declined"),
            // A reason means nohmi withdrew it. Without one the person said no.
            isNull(computerActions.reason),
            gte(computerActions.finishedAt, new Date(now().getTime() - day)),
          ),
        )
        .limit(1);
      if (refused)
        throw new AppError("conflict", "The person said no to this. Ask again in a day.");
    }
    const all = await everyone(tx, userId);
    if (!possible(all, target).includes(input.kind))
      throw new AppError(
        "conflict",
        input.kind === "wake"
          ? isComputerOn(target.lastSeenAt, now())
            ? `${aboutComputer(target.name)} is already on.`
            : `Nothing that is on can wake ${it} now.`
          : isComputerOn(target.lastSeenAt, now())
            ? `${aboutComputer(target.name)} isn’t set up to do that.`
            : `${aboutComputer(target.name)} is off.`,
      );
    const cleanup = input.kind === "clear" ? target.cleanup : null;
    if (input.kind === "clear" && cleanup?.digest !== input.digest)
      throw new AppError("conflict", "These files changed. Look at the list again.");
    const [row] = current
      ? await tx
          .update(computerActions)
          .set({ status: "waiting", allowedAt: allowed })
          .where(eq(computerActions.id, current.id))
          .returning()
      : await tx
          .insert(computerActions)
          .values({
            computerId,
            runnerId: input.kind === "wake" ? (waker(all, target)?.id ?? target.id) : target.id,
            kind: input.kind,
            status: allowed ? "waiting" : "asked",
            connectionId: agent ? (principal.authorizationConnectionId ?? null) : null,
            askedBy: await appName(tx, principal),
            digest: cleanup?.digest ?? null,
            label: cleanup?.label ?? null,
            bytes: cleanup?.bytes ?? null,
            askedAt: now(),
            allowedAt: allowed,
          })
          .returning();
    if (!row) throw new AppError("internal_error", "This could not be started.");
    await tx.insert(auditEvents).values(
      auditValues({
        action: row.status === "asked" ? "computer.action_asked" : "computer.action_started",
        entityType: "computer",
        entityId: computerId,
        before: current ? actionAudit(current) : null,
        after: actionAudit(row),
        principal,
        requestId,
      }),
    );
    return row;
  }

  return {
    overview,

    /** One line to run on a computer. The code in it works once, for half an hour. */
    async startPairing({ principal, requestId }: Context): Promise<ComputerPairing> {
      const code = generateToken("add");
      const expiresAt = new Date(now().getTime() + computerPairingMs);
      const pairingId = await db.transaction(async (tx) => {
        await tx
          .delete(computerPairings)
          .where(
            and(
              eq(computerPairings.userId, principal.userId),
              lt(computerPairings.expiresAt, now()),
            ),
          );
        // A line is shown once, so an old one nobody used makes way for the new one.
        const kept = tx
          .select({ id: computerPairings.id })
          .from(computerPairings)
          .where(eq(computerPairings.userId, principal.userId))
          .orderBy(desc(computerPairings.expiresAt), desc(computerPairings.createdAt))
          .limit(mostPairings - 1);
        await tx
          .delete(computerPairings)
          .where(
            and(
              eq(computerPairings.userId, principal.userId),
              notInArray(computerPairings.id, kept),
            ),
          );
        const [pairing] = await tx
          .insert(computerPairings)
          .values({ userId: principal.userId, codeHash: hashToken(code), expiresAt })
          .returning({ id: computerPairings.id });
        if (!pairing) throw new AppError("internal_error", "This could not be started.");
        await tx.insert(auditEvents).values(
          auditValues({
            action: "computer.pairing_started",
            entityType: "computer_pairing",
            entityId: pairing.id,
            before: null,
            after: { expiresAt: expiresAt.toISOString() },
            principal,
            requestId,
          }),
        );
        return pairing.id;
      });
      const base = `${apiBaseUrl.replace(/\/$/, "")}/v1/computer-reports`;
      return {
        id: pairingId,
        expiresAt: expiresAt.toISOString(),
        commands: {
          macos: `curl -fsSL ${base}/setup/macos | bash -s -- ${code}`,
          windows: `$env:NOHMI_CODE='${code}'; irm ${base}/setup/windows | iex`,
        },
      };
    },

    /** The new computer trades its code for a token of its own. */
    async pair(input: PairComputerInput, requestId: string): Promise<{ token: string }> {
      const token = generateToken("computer");
      await db.transaction(async (tx) => {
        const [pairing] = await tx
          .delete(computerPairings)
          .where(
            and(
              eq(computerPairings.codeHash, hashToken(input.code)),
              gte(computerPairings.expiresAt, now()),
            ),
          )
          .returning();
        if (!pairing)
          throw new AppError(
            "unauthorized",
            "This code was already used or ran out. Get a new one in nohmi, in Settings, Devices.",
          );
        const { userId } = pairing;
        await lock(tx, userId);
        const mine = await tx.select().from(computers).where(inUser(userId));
        // Setting the same computer up again keeps its history, its access and its name.
        const again = mine.find((row) => row.machineHash === hashToken(input.machine));
        if (!again && mine.length >= most)
          throw new AppError("conflict", `nohmi keeps up to ${most} computers.`);
        const [row] = again
          ? await tx
              .update(computers)
              .set({ tokenHash: hashToken(token), kind: input.kind, updatedAt: now() })
              .where(eq(computers.id, again.id))
              .returning()
          : await tx
              .insert(computers)
              .values({
                userId,
                name: freeName(input.name, mine),
                machineHash: hashToken(input.machine),
                platform: input.platform,
                kind: input.kind,
                alwaysOn: input.kind === "mini",
                tokenHash: hashToken(token),
              })
              .returning();
        if (!row) throw new AppError("internal_error", "This computer could not be added.");
        // The page that showed the line waits for the event with its own id, also when the computer
        // isn't new.
        await tx.insert(computerEvents).values({
          id: pairing.id,
          computerId: row.id,
          kind: "added",
          detail: again ? "Set up again" : null,
          at: now(),
        });
        await tx.insert(auditEvents).values(
          auditValues({
            action: again ? "computer.set_up_again" : "computer.added",
            entityType: "computer",
            entityId: row.id,
            before: null,
            after: { name: row.name, platform: row.platform, kind: row.kind },
            principal: { actorId: userId, actorType: "user", userId },
            requestId,
          }),
        );
      });
      return { token };
    },

    /** What a computer says about itself, and what it is asked to do in return. */
    async report(token: string, input: ComputerReport): Promise<ComputerReportReply> {
      const at = now();
      let from: { id: string; name: string; userId: string } | undefined;
      const reply = await db.transaction(async (tx) => {
        const tokenHash = hashToken(token);
        const [known] = await tx
          .select({ userId: computers.userId })
          .from(computers)
          .where(eq(computers.tokenHash, tokenHash))
          .limit(1);
        if (known) await lock(tx, known.userId);
        const [row] = await tx
          .select()
          .from(computers)
          .where(eq(computers.tokenHash, tokenHash))
          .limit(1);
        if (!row) throw new AppError("unauthorized", "This computer is no longer in nohmi.");
        from = row;
        // "Couldn't tell" says nothing new, so what was waiting on this same version still is.
        const reading = {
          ...input.reading,
          updates:
            input.reading.updates ??
            (row.reading?.osVersion === input.reading.osVersion ? row.reading.updates : null),
        };

        for (const result of input.results) {
          const [action] = await tx
            .select()
            .from(computerActions)
            .where(
              and(
                eq(computerActions.id, result.id),
                eq(computerActions.runnerId, row.id),
                eq(computerActions.status, "running"),
              ),
            )
            .limit(1);
          if (!action) continue;
          if (!result.ok)
            await finish(tx, action.id, {
              status: "failed",
              reason: result.reason || "The computer couldn’t do it.",
            });
          // A sent wake-up proves nothing, and a restart isn't over until the computer is back.
          else if (action.kind === "clear")
            await finish(tx, action.id, {
              status: "done",
              bytes: result.freedBytes ?? action.bytes,
            });
          else if (action.kind === "restart_nohmi") await finish(tx, action.id, { status: "done" });
        }
        const startedAt = new Date(at.getTime() - reading.uptimeSeconds * 1000);
        const pending = await tx
          .select()
          .from(computerActions)
          .where(
            and(
              eq(computerActions.computerId, row.id),
              inArray(computerActions.kind, ["wake", "restart"]),
              inArray(computerActions.status, ["waiting", "running"]),
            ),
          );
        let restarted = false;
        for (const action of pending) {
          if (action.kind === "wake")
            await tx
              .update(computerActions)
              .set({ status: "done", finishedAt: at })
              .where(eq(computerActions.id, action.id));
          else if (action.startedAt && startedAt >= action.startedAt) {
            restarted = true;
            await finish(tx, action.id, { status: "done" });
          }
        }
        await settle(tx, row.userId);
        // The person says yes to what they can still look at. An app may ask again about the new list.
        const asked = await tx
          .select()
          .from(computerActions)
          .where(and(eq(computerActions.runnerId, row.id), eq(computerActions.status, "asked")));
        for (const action of asked) {
          const moved =
            action.kind === "clear" &&
            input.cleanup !== undefined &&
            input.cleanup?.digest !== action.digest;
          if (moved || !input.can.includes(action.kind))
            await tx
              .update(computerActions)
              .set({
                status: "declined",
                reason: moved ? "The files changed." : "The computer may no longer do that.",
                finishedAt: at,
              })
              .where(eq(computerActions.id, action.id));
        }

        const events: (typeof computerEvents.$inferInsert)[] = [];
        if (row.reading && row.reading.osVersion !== reading.osVersion)
          events.push({ computerId: row.id, kind: "update", detail: reading.osVersion, at });
        else if (
          row.lastSeenAt &&
          !restarted &&
          // A minute of slack for clocks that disagree.
          startedAt.getTime() > row.lastSeenAt.getTime() + minute
        )
          events.push({ computerId: row.id, kind: "restart", at });
        if (events.length) await tx.insert(computerEvents).values(events);

        const waitingUpdate = reading.updates?.[0];
        await tx
          .update(computers)
          .set({
            reporterVersion: input.reporter,
            lastSeenAt: at,
            reading,
            can: [...new Set(input.can)],
            wake: input.wake,
            ...(input.storage && { storage: input.storage }),
            ...(input.cleanup !== undefined && { cleanup: input.cleanup }),
            updateSince: !waitingUpdate
              ? null
              : waitingUpdate === row.reading?.updates?.[0]
                ? (row.updateSince ?? at)
                : at,
            updatedAt: at,
          })
          .where(eq(computers.id, row.id));

        const today = localDateToIso(localDateAt(at, await timeZoneOf(tx, row.userId)));
        const usage = {
          usedBytes: reading.disk.totalBytes - reading.disk.freeBytes,
          totalBytes: reading.disk.totalBytes,
        };
        const [saved] = await tx
          .insert(computerDays)
          .values({ computerId: row.id, day: today, ...usage })
          .onConflictDoUpdate({ target: [computerDays.computerId, computerDays.day], set: usage })
          .returning({ first: sql<boolean>`xmax = 0` });
        if (saved?.first) {
          const old = new Date(at.getTime() - 90 * day);
          await tx
            .delete(computerDays)
            .where(
              and(
                eq(computerDays.computerId, row.id),
                lt(computerDays.day, old.toISOString().slice(0, 10)),
              ),
            );
          await tx
            .delete(computerEvents)
            .where(and(eq(computerEvents.computerId, row.id), lt(computerEvents.at, old)));
          await tx
            .delete(computerActions)
            .where(
              and(
                eq(computerActions.computerId, row.id),
                lt(computerActions.askedAt, old),
                notInArray(computerActions.status, [...open]),
              ),
            );
        }

        const claimed = await tx
          .update(computerActions)
          .set({ status: "running", startedAt: at })
          .where(
            and(
              // Checked again on the row itself, in case an app was just signed out.
              eq(computerActions.status, "waiting"),
              inArray(
                computerActions.id,
                tx
                  .select({ id: computerActions.id })
                  .from(computerActions)
                  .where(
                    and(
                      eq(computerActions.runnerId, row.id),
                      eq(computerActions.status, "waiting"),
                    ),
                  )
                  .orderBy(asc(computerActions.askedAt))
                  .limit(mostOrders),
              ),
            ),
          )
          .returning();
        // The reporter stops at a restart, so anything else goes first.
        claimed.sort((a, b) => Number(a.kind === "restart") - Number(b.kind === "restart"));
        const orders: ComputerOrder[] = [];
        for (const action of claimed) {
          const [target] =
            action.kind === "wake"
              ? await tx
                  .select({ wake: computers.wake })
                  .from(computers)
                  .where(eq(computers.id, action.computerId))
                  .limit(1)
              : [];
          orders.push({
            id: action.id,
            kind: action.kind,
            ...(action.digest && { digest: action.digest }),
            ...(target && { wake: target.wake }),
          });
        }
        return { orders };
      });
      // Its own step, so a problem with storage never costs a computer its orders.
      if (!icloud || !from) return reply;
      if (input.icloud)
        await icloud.read(from.userId, from.name, input.icloud).catch(() => undefined);
      const work = await icloud
        .work(from, input.icloudFiles, input.icloudResults)
        // Its results are safe: the change is sent again, and the Mac sees that it is done.
        .catch(() => null);
      return work && (work.list || work.changes.length) ? { ...reply, icloud: work } : reply;
    },

    /** One part of the list of iCloud Drive's file names, from the Mac that was asked for it. */
    async icloudNames(token: string, page: ICloudNames): Promise<void> {
      const [from] = await db
        .select({ id: computers.id, userId: computers.userId })
        .from(computers)
        .where(eq(computers.tokenHash, hashToken(token)))
        .limit(1);
      if (!from) throw new AppError("unauthorized", "This computer is no longer in nohmi.");
      await icloud?.saveNames(from, page);
    },

    async update(context: Context, id: string, input: UpdateComputerInput) {
      const { principal, requestId } = context;
      person(principal);
      await db.transaction(async (tx) => {
        await lock(tx, principal.userId);
        const before = await owned(tx, principal.userId, id);
        await tx
          .update(computers)
          .set({
            ...(input.name !== undefined && { name: input.name }),
            ...(input.alwaysOn !== undefined && { alwaysOn: input.alwaysOn }),
            updatedAt: now(),
          })
          .where(eq(computers.id, id));
        await tx.insert(auditEvents).values(
          auditValues({
            action: "computer.changed",
            entityType: "computer",
            entityId: id,
            before: { name: before.name, alwaysOn: before.alwaysOn },
            after: {
              name: input.name ?? before.name,
              alwaysOn: input.alwaysOn ?? before.alwaysOn,
            },
            principal,
            requestId,
          }),
        );
      });
      return overview(principal);
    },

    /** Ends its token too, so its reporter is refused from then on. */
    async remove(context: Context, id: string, { onlyQuiet = false } = {}) {
      const { principal, requestId } = context;
      person(principal);
      await db.transaction(async (tx) => {
        await lock(tx, principal.userId);
        const before = await owned(tx, principal.userId, id);
        if (onlyQuiet && isComputerOn(before.lastSeenAt, now()))
          throw new AppError("conflict", `${aboutComputer(before.name)} is back on.`);
        await tx.delete(computers).where(eq(computers.id, id));
        await tx.insert(auditEvents).values(
          auditValues({
            action: "computer.removed",
            entityType: "computer",
            entityId: id,
            before: { name: before.name, platform: before.platform },
            after: null,
            principal,
            requestId,
          }),
        );
      });
      return overview(principal);
    },

    async setAccess(context: Context, id: string, { connectionId, level }: SetComputerAccessInput) {
      const { principal, requestId } = context;
      person(principal);
      const { userId } = principal;
      await db.transaction(async (tx) => {
        // Signing the app out takes this first too, so a level can't outlive its connection.
        await lockConnectionGrants(tx, userId, connectionId);
        await lock(tx, userId);
        await owned(tx, userId, id);
        const one = and(
          eq(computerAccess.computerId, id),
          eq(computerAccess.connectionId, connectionId),
        );
        const [before] = await tx
          .select({ level: computerAccess.level })
          .from(computerAccess)
          .where(one)
          .limit(1);
        if (level === "off") await endComputerAccess(tx, [connectionId], now(), id);
        else {
          const [live] = await tx
            .select({ id: accessTokens.id })
            .from(accessTokens)
            .where(
              and(
                eq(accessTokens.userId, userId),
                eq(accessTokens.authorizationConnectionId, connectionId),
                activeHostConnectionGrant(now()),
              ),
            )
            .limit(1);
          if (!live) throw new AppError("not_found", "This app is no longer connected.");
          await tx
            .insert(computerAccess)
            .values({ computerId: id, connectionId, level })
            .onConflictDoUpdate({
              target: [computerAccess.computerId, computerAccess.connectionId],
              set: { level },
            });
          if (level === "look") await withdrawComputerActions(tx, [connectionId], now(), id);
        }
        await tx.insert(auditEvents).values(
          auditValues({
            action: "computer.access_changed",
            entityType: "computer",
            entityId: id,
            before: { connectionId, level: before?.level ?? "off" },
            after: { connectionId, level },
            principal,
            requestId,
          }),
        );
      });
      return overview(principal);
    },

    /** The person starts it now. An app may wake a computer; for anything else it asks first. */
    async run(context: Context, id: string, input: RunComputerActionInput) {
      const { userId, actorType, actorId, authorizationConnectionId } = context.principal;
      const action = await db.transaction(async (tx) => {
        if (actorType === "agent")
          await lockConnectionGrants(tx, userId, authorizationConnectionId ?? actorId);
        await lock(tx, userId);
        await settle(tx, userId);
        return begin(tx, context, id, input);
      });
      return shownAction(action);
    },

    async answer(context: Context, { id, answer }: AnswerComputerQuestionInput) {
      const { principal, requestId } = context;
      person(principal);
      const { userId } = principal;
      const { question } = await overview(principal);
      if (question?.id !== id)
        throw new AppError("conflict", "This was already answered, or it is no longer true.");
      const { computerId, computerName } = question;
      const [kind] = id.split(":");
      const yes = answer === "yes";
      const remember = async (tx: Tx) => {
        await lock(tx, userId);
        const questionId = kind === "clear" ? `room:${computerId}` : id;
        const [seen] = await tx
          .select({ at: computerAnswers.answeredAt })
          .from(computerAnswers)
          .where(
            and(
              eq(computerAnswers.computerId, computerId),
              eq(computerAnswers.questionId, questionId),
            ),
          )
          .limit(1);
        // Two taps on Yes must not make two tasks.
        if (seen && now().getTime() - seen.at.getTime() < minute)
          throw new AppError("conflict", "This was already answered.");
        await tx
          .insert(computerAnswers)
          .values({ computerId, questionId, answeredAt: now() })
          .onConflictDoUpdate({
            target: [computerAnswers.computerId, computerAnswers.questionId],
            set: { answeredAt: now() },
          });
        await tx.insert(auditEvents).values(
          auditValues({
            action: "computer.question_answered",
            entityType: "computer",
            entityId: computerId,
            before: null,
            after: { question: question.title, answer },
            principal,
            requestId,
          }),
        );
      };

      if (kind === "action") {
        const actionId = id.slice("action:".length);
        await db.transaction(async (tx) => {
          await lock(tx, userId);
          const [asked] = await tx
            .select()
            .from(computerActions)
            .where(and(eq(computerActions.id, actionId), eq(computerActions.status, "asked")))
            .limit(1);
          if (!asked) throw new AppError("conflict", "This was already answered.");
          if (yes) {
            await begin(tx, context, computerId, {
              kind: asked.kind,
              ...(asked.digest && { digest: asked.digest }),
            });
            return;
          }
          const [row] = await tx
            .update(computerActions)
            .set({ status: "declined", finishedAt: now() })
            .where(eq(computerActions.id, actionId))
            .returning();
          await tx.insert(auditEvents).values(
            auditValues({
              action: "computer.action_declined",
              entityType: "computer",
              entityId: computerId,
              before: actionAudit(asked),
              after: row ? actionAudit(row) : null,
              principal,
              requestId,
            }),
          );
        });
      } else if (kind === "clear" && yes) {
        const digest = id.split(":")[2];
        await db.transaction(async (tx) => {
          await lock(tx, userId);
          await begin(tx, context, computerId, { kind: "clear", ...(digest && { digest }) });
        });
      } else if (kind === "quiet" && yes) {
        await this.remove(context, computerId, { onlyQuiet: true });
      } else if (yes) {
        const title = {
          room: `Make room on ${theComputer(computerName)}`,
          update: `Update ${theComputer(computerName)}`,
          copy: `Set up a backup of ${theComputer(computerName)}`,
        }[kind as "room" | "update" | "copy"];
        await tasks.create(createTaskInputSchema.parse({ title }), context, remember);
      } else await db.transaction(remember);
      return overview(principal);
    },
  };
}
