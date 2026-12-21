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
import type { ObservationRecord } from "../observations/observations.js";
import type { AppEnv } from "../types.js";
import { parseBody, requireHuman, requireScope } from "./support.js";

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

export const eraseObservationInputSchema = z.object({
  id: z.string().min(1).max(500),
  requestId: z.string().trim().min(1).max(200),
  expectedRevision: z.number().int().min(1),
});

/** Adapter errors are plain messages; map them to stable API errors without echoing state. */
function apiError(error: unknown): never {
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
      actorId: principal.userId,
      trackerIds: ids,
      writableTrackerIds: principal.scopes.has("tracking:write") ? ids : [],
      sensitiveTrackerIds: human(c)
        ? trackers
            .filter((tracker) => tracker.sensitive || tracker.historicalSensitive)
            .map((t) => t.id)
        : [],
    };
  };

  app.get("/v1/trackers", async (c) =>
    c.json({
      trackers: await listTrackerDefinitions(db, c.get("principal").userId, {
        includeSensitive: human(c),
      }),
    }),
  );
  app.post("/v1/trackers", requireScope("tracking:write"), requireHuman, async (c) => {
    const input = await parseBody(c, trackerInputSchema);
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
  app.post("/v1/trackers/:id/archive", requireScope("tracking:write"), requireHuman, async (c) => {
    const id = z.uuid().parse(c.req.param("id"));
    if (!(await archiveTrackerDefinition(db, c.get("principal").userId, id)))
      throw new AppError("not_found", "Tracker unavailable.");
    return c.json({ archived: true });
  });

  app.get("/v1/observations", async (c) => {
    const query = z
      .object({
        trackerId: z.union([z.uuid(), z.array(z.uuid()).min(1).max(20)]),
        search: z.string().trim().max(200).optional(),
      })
      .parse({ trackerId: c.req.queries("trackerId"), search: c.req.query("search") });
    const trackerIds = [query.trackerId].flat();
    const access = await grants(c);
    const history = await readStoredObservationHistory(db, {
      ownerId: access.ownerId,
      trackerIds,
      readableTrackerIds: access.trackerIds,
      sensitiveTrackerIds: access.sensitiveTrackerIds,
      ...(query.search ? { search: query.search } : {}),
    });
    // Unreadable trackers yield "restricted" coverage and a null total, never a zero.
    return c.json({
      coverage: history.coverage,
      total: history.total,
      entries: history.entries.map((entry) => ({
        id: entry.id,
        trackerId: entry.trackerId,
        revision: entry.revision,
        value: entry.value,
        unit: entry.unit,
        observedAt: entry.observedAt,
        recordedAt: entry.recordedAt,
        timeZone: entry.timeZone,
        source: entry.source.kind,
      })),
    });
  });
  app.post("/v1/observations", requireScope("tracking:write"), requireHuman, async (c) => {
    const input = await parseBody(c, observationInputSchema);
    const access = await grants(c);
    const trackers = await listTrackerDefinitions(db, access.ownerId, { includeSensitive: true });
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
  });
  app.post("/v1/observations/erase", requireScope("tracking:write"), requireHuman, async (c) => {
    const input = await parseBody(c, eraseObservationInputSchema);
    try {
      const record = await applyStoredObservation(db, { kind: "erase", ...input }, await grants(c));
      return c.json({ observation: present(record) });
    } catch (error) {
      apiError(error);
    }
  });
}
