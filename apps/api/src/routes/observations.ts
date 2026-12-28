import type { Database } from "@personal-os/database";
import type { Context, Hono } from "hono";
import { z } from "zod";
import { AppError } from "../errors.js";
import {
  applyStoredObservation,
  archiveTrackerDefinition,
  createTrackerDefinition,
  listTrackerDefinitions,
  ObservationStoreError,
  readStoredObservationHistory,
} from "../observations/observation-store.js";
import type { ObservationRecord, readObservationHistory } from "../observations/observations.js";
import {
  confirmTrackerSession,
  discardTrackerSession,
  listTrackerSessions,
  presentSession,
  readTrackerSession,
  startTrackerSession,
  TrackerSessionError,
  transitionTrackerSession,
} from "../observations/tracker-sessions.js";
import type { AppEnv } from "../types.js";
import { parseBody, personOrDirectedAgent, requireScope } from "./support.js";

export const trackerInputSchema = z.object({
  name: z.string().trim().min(1).max(200),
  kind: z.enum(["yes_no", "count", "duration", "rating", "quantity", "text"]),
  unit: z.string().trim().max(40).nullable().optional(),
  sensitive: z.boolean().optional(),
});

export const observationInputSchema = z.object({
  trackerId: z.uuid(),
  /** Client-chosen stable ID for this direct entry; retries and corrections reuse it. */
  entryId: z.string().trim().min(1).max(200),
  entryRevision: z.number().int().min(1),
  requestId: z.string().trim().min(1).max(200),
  value: z.union([z.boolean(), z.number(), z.string().max(5000)]),
  observedAt: z.iso.datetime({ offset: true }),
  timeZone: z.string().trim().min(1).max(100),
  expectedRevision: z.number().int().min(1).optional(),
});

/** Erase, Trash and restore all name one observation at the revision the client last saw. */
export const eraseObservationInputSchema = z.object({
  id: z.string().min(1).max(500),
  requestId: z.string().trim().min(1).max(200),
  expectedRevision: z.number().int().min(1),
});

const historyEntry = (entry: ReturnType<typeof readObservationHistory>["entries"][number]) => ({
  id: entry.id,
  trackerId: entry.trackerId,
  revision: entry.revision,
  value: entry.value,
  unit: entry.unit,
  observedAt: entry.observedAt,
  recordedAt: entry.recordedAt,
  timeZone: entry.timeZone,
  source: entry.source.kind,
});

export const trackerSessionStartSchema = z.object({
  /** Client-chosen so a retried start returns the same session. */
  id: z.uuid(),
  trackerId: z.uuid(),
  timeZone: z.string().trim().min(1).max(100),
});

export const trackerSessionTransitionSchema = z.object({
  expectedRevision: z.number().int().min(1),
});

export const trackerSessionConfirmSchema = z.object({
  /** 1 for the first confirmation; each correction uses the next number. Retries reuse it. */
  confirmationRevision: z.number().int().min(1),
  correctedMinutes: z.number().min(0).max(1440).optional(),
  expectedObservationRevision: z.number().int().min(1).optional(),
  linkedObservationId: z.string().min(1).max(500).optional(),
});

/** Adapter errors are plain messages; map them to stable API errors without echoing state. */
function apiError(error: unknown): never {
  if (error instanceof TrackerSessionError) throw new AppError(error.code, error.message);
  if (error instanceof ObservationStoreError) throw new AppError("invalid_request", error.message);
  const message = error instanceof Error ? error.message : "";
  if (message.includes("denied")) throw new AppError("forbidden", "Tracker access denied.");
  if (message === "Observation unavailable" || message === "Observation owner mismatch")
    throw new AppError("not_found", "Observation unavailable.");
  if (
    message.includes("conflict") ||
    message.includes("stale") ||
    message.includes("payload changed") ||
    message.includes("requires expected revision") ||
    message.includes("Link requires")
  )
    throw new AppError("conflict", message);
  if (
    message.startsWith("Invalid") ||
    message.startsWith("Missing") ||
    message.startsWith("Negative") ||
    message.includes("mismatch") ||
    message.includes("migrate explicitly") ||
    error instanceof RangeError
  )
    throw new AppError("invalid_request", message || "Invalid observation.");
  throw error;
}

/** Direct entries are the only source a client can name; chart and timer sources stay internal. */
function present(record: ObservationRecord | null) {
  if (!record) return null;
  const latest = record.erased ? undefined : record.history.at(-1);
  return {
    id: record.id,
    trackerId: record.definition.id,
    revision: record.revision,
    erased: record.erased,
    trashed: Boolean(record.trashed),
    value: latest?.value ?? null,
    unit: record.definition.unit,
    observedAt: latest?.observedAt ?? null,
    recordedAt: latest?.recordedAt ?? null,
    timeZone: latest?.timeZone ?? null,
  };
}

export function registerObservationRoutes(app: Hono<AppEnv>, db: Database) {
  app.use("/v1/trackers", requireScope("tracking:read"));
  app.use("/v1/trackers/*", requireScope("tracking:read"));
  app.use("/v1/observations", requireScope("tracking:read"));
  app.use("/v1/observations/*", requireScope("tracking:read"));
  app.use("/v1/tracker-sessions", requireScope("tracking:read"));
  app.use("/v1/tracker-sessions/*", requireScope("tracking:read"));
  const human = (c: Context<AppEnv>) => c.get("principal").actorType === "user";
  // Sensitive trackers need an explicit grant; until I1 grants exist only the owner's session has one.
  const grants = async (c: Context<AppEnv>) => {
    const principal = c.get("principal");
    const trackers = await listTrackerDefinitions(db, principal.userId, {
      includeSensitive: human(c),
    });
    const ids = trackers.map((tracker) => tracker.id);
    return {
      ownerId: principal.userId,
      actorId: principal.actorId,
      trackerIds: ids,
      writableTrackerIds: principal.scopes.has("tracking:write") ? ids : [],
      sensitiveTrackerIds: human(c)
        ? trackers
            .filter((tracker) => tracker.sensitive || tracker.historicalSensitive)
            .map((t) => t.id)
        : [],
    };
  };

  /** The person reaches every tracker of theirs. For an agent a private one does not exist. */
  const reaches = async (c: Context<AppEnv>, trackerId: string) =>
    human(c) || (await grants(c)).trackerIds.includes(trackerId);
  const requireSession = async (c: Context<AppEnv>, id: string) => {
    if (human(c)) return;
    const row = await readTrackerSession(db, c.get("principal").userId, id);
    if (!row || !(await reaches(c, row.trackerId)))
      throw new AppError("not_found", "Session unavailable.");
  };

  app.get("/v1/trackers", async (c) =>
    c.json({
      trackers: await listTrackerDefinitions(db, c.get("principal").userId, {
        includeSensitive: human(c),
      }),
    }),
  );
  app.post("/v1/trackers", requireScope("tracking:write"), personOrDirectedAgent(), async (c) => {
    const input = await parseBody(c, trackerInputSchema);
    if (input.sensitive && !human(c))
      throw new AppError("forbidden", "Only the person can add a private tracker.");
    try {
      const tracker = await createTrackerDefinition(db, c.get("principal").userId, input);
      return c.json(
        { tracker: { ...tracker, name: input.name, revision: 1, archived: false } },
        201,
      );
    } catch (error) {
      apiError(error);
    }
  });
  app.post(
    "/v1/trackers/:id/archive",
    requireScope("tracking:write"),
    personOrDirectedAgent(),
    async (c) => {
      const id = z.uuid().parse(c.req.param("id"));
      if (!(await reaches(c, id))) throw new AppError("not_found", "Tracker unavailable.");
      if (!(await archiveTrackerDefinition(db, c.get("principal").userId, id)))
        throw new AppError("not_found", "Tracker unavailable.");
      return c.json({ archived: true });
    },
  );

  app.get("/v1/observations", async (c) => {
    const query = z
      .object({
        trackerId: z.union([z.uuid(), z.array(z.uuid()).min(1).max(20)]),
        search: z.string().trim().max(200).optional(),
        view: z.enum(["active", "trash"]).optional(),
      })
      .parse({
        trackerId: c.req.queries("trackerId"),
        search: c.req.query("search"),
        view: c.req.query("view"),
      });
    const trackerIds = [query.trackerId].flat();
    const access = await grants(c);
    const history = await readStoredObservationHistory(db, {
      ownerId: access.ownerId,
      trackerIds,
      readableTrackerIds: access.trackerIds,
      sensitiveTrackerIds: access.sensitiveTrackerIds,
      ...(query.search ? { search: query.search } : {}),
      ...(query.view ? { view: query.view } : {}),
    });
    // Unreadable trackers yield "restricted" coverage and a null total, never a zero.
    // Trash has no total: trashed entries never count toward a goal or habit.
    return c.json({
      coverage: history.coverage,
      total: history.total,
      entries: history.entries.map(historyEntry),
    });
  });
  // Export carries every readable, unerased record with its full revision history and Trash state.
  app.get("/v1/observations/export", async (c) => {
    const access = await grants(c);
    const trackers = await listTrackerDefinitions(db, access.ownerId, {
      includeSensitive: human(c),
    });
    const history = await readStoredObservationHistory(db, {
      ownerId: access.ownerId,
      trackerIds: access.trackerIds,
      readableTrackerIds: access.trackerIds,
      sensitiveTrackerIds: access.sensitiveTrackerIds,
      view: "all",
    });
    return c.json({
      exportedAt: new Date().toISOString(),
      trackers,
      observations: history.entries.map((entry) => ({
        ...historyEntry(entry),
        trashed: entry.trashed,
        history: entry.history.map((revision) => ({
          revision: revision.revision,
          value: revision.value,
          observedAt: revision.observedAt,
          recordedAt: revision.recordedAt,
          timeZone: revision.timeZone,
          source: revision.source.kind,
          actor: revision.actorId === access.ownerId ? "owner" : "agent",
        })),
      })),
    });
  });
  app.post(
    "/v1/observations",
    requireScope("tracking:write"),
    personOrDirectedAgent(),
    async (c) => {
      const input = await parseBody(c, observationInputSchema);
      const access = await grants(c);
      const trackers = await listTrackerDefinitions(db, access.ownerId, {
        includeSensitive: human(c),
      });
      const tracker = trackers.find((entry) => entry.id === input.trackerId);
      if (!tracker) throw new AppError("forbidden", "Tracker access denied.");
      try {
        const record = await applyStoredObservation(
          db,
          {
            kind: "record",
            ownerId: access.ownerId,
            definition: {
              id: tracker.id,
              kind: tracker.kind,
              unit: tracker.unit,
              sensitive: tracker.sensitive,
              historicalSensitive: tracker.historicalSensitive,
            },
            source: { kind: "direct", id: input.entryId },
            sourceRevision: input.entryRevision,
            requestId: input.requestId,
            actorId: access.actorId,
            value: input.value,
            observedAt: input.observedAt,
            recordedAt: new Date().toISOString(),
            timeZone: input.timeZone,
            ...(input.expectedRevision === undefined
              ? {}
              : { expectedRevision: input.expectedRevision }),
          },
          access,
        );
        return c.json({ observation: present(record) });
      } catch (error) {
        apiError(error);
      }
    },
  );
  // Undo of a new entry moves it to Trash; restore brings it back. Erase is permanent.
  for (const kind of ["erase", "trash", "restore"] as const) {
    app.post(
      `/v1/observations/${kind}`,
      requireScope("tracking:write"),
      personOrDirectedAgent(),
      async (c) => {
        if (kind === "erase" && !human(c))
          throw new AppError("forbidden", "Only the person can erase an entry for good.");
        const input = await parseBody(c, eraseObservationInputSchema);
        try {
          const record = await applyStoredObservation(db, { kind, ...input }, await grants(c));
          return c.json({ observation: present(record) });
        } catch (error) {
          apiError(error);
        }
      },
    );
  }

  // Timed sessions for duration habits. Agents never see a sensitive tracker's sessions.
  app.get("/v1/tracker-sessions", async (c) => {
    const access = await grants(c);
    const now = new Date();
    const rows = await listTrackerSessions(db, access.ownerId, access.trackerIds);
    return c.json({ sessions: rows.map((row) => presentSession(row, now)) });
  });
  app.post(
    "/v1/tracker-sessions",
    requireScope("tracking:write"),
    personOrDirectedAgent(),
    async (c) => {
      const input = await parseBody(c, trackerSessionStartSchema);
      if (!(await reaches(c, input.trackerId)))
        throw new AppError("not_found", "Tracker unavailable.");
      const now = new Date();
      try {
        const row = await startTrackerSession(db, c.get("principal").userId, input, now);
        return c.json({ session: presentSession(row, now) });
      } catch (error) {
        apiError(error);
      }
    },
  );
  for (const action of ["pause", "resume", "stop"] as const) {
    app.post(
      `/v1/tracker-sessions/:id/${action}`,
      requireScope("tracking:write"),
      personOrDirectedAgent(),
      async (c) => {
        const id = z.uuid().parse(c.req.param("id"));
        await requireSession(c, id);
        const input = await parseBody(c, trackerSessionTransitionSchema);
        const now = new Date();
        try {
          const row = await transitionTrackerSession(
            db,
            c.get("principal").userId,
            id,
            action,
            input.expectedRevision,
            now,
          );
          return c.json({ session: presentSession(row, now) });
        } catch (error) {
          apiError(error);
        }
      },
    );
  }
  app.post(
    "/v1/tracker-sessions/:id/discard",
    requireScope("tracking:write"),
    personOrDirectedAgent(),
    async (c) => {
      const id = z.uuid().parse(c.req.param("id"));
      await requireSession(c, id);
      const now = new Date();
      try {
        const row = await discardTrackerSession(db, c.get("principal").userId, id, now);
        return c.json({ session: presentSession(row, now) });
      } catch (error) {
        apiError(error);
      }
    },
  );
  app.post(
    "/v1/tracker-sessions/:id/confirm",
    requireScope("tracking:write"),
    personOrDirectedAgent(),
    async (c) => {
      const id = z.uuid().parse(c.req.param("id"));
      await requireSession(c, id);
      const input = await parseBody(c, trackerSessionConfirmSchema);
      const now = new Date();
      try {
        const result = await confirmTrackerSession(
          db,
          c.get("principal").userId,
          id,
          input,
          now,
          c.get("principal").actorId,
        );
        return c.json({
          session: presentSession(result.session, now),
          observation: present(result.observation),
        });
      } catch (error) {
        apiError(error);
      }
    },
  );
}
