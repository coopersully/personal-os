import { createHash, randomUUID } from "node:crypto";
import {
  auditEvents,
  type Database,
  reminders,
  ritualActions,
  ritualDefinitionRevisions,
  ritualDefinitions,
  ritualOccurrences,
  ritualRequests,
  ritualResponses,
  trackerDefinitions,
  users,
} from "@personal-os/database";
import {
  currentRitualWindow,
  localDateAt,
  localDateTimeToUtc,
  normalizeRitualDefinitionInput,
  type RitualAction,
  type RitualActionInput,
  type RitualActionResult,
  type RitualDefinition,
  type RitualDefinitionInput,
  type RitualOccurrence,
  type RitualResponse,
  type RitualResponseInput,
  type RitualState,
  type RitualStep,
  ritualAnswerIsValid,
  ritualCanFinish,
  ritualDefinitionForDate,
  ritualIsFullyAnswered,
  ritualMaximumEnabled,
  ritualSkipUndoMs,
  ritualStepType,
  ritualStreakCount,
  unfinishedOptionalRitualSteps,
  upcomingRitualWindows,
} from "@personal-os/domain";
import { and, asc, desc, eq, gt, gte, lt, lte, or, sql } from "drizzle-orm";
import { readActiveReminderPreferences } from "./active-reminder-preferences.js";
import { auditValues } from "./audit.js";
import { AppError } from "./errors.js";
import {
  applyStoredObservation,
  deleteChartObservations,
} from "./observations/observation-store.js";
import { chartObservation } from "./observations/observations.js";
import type { Principal } from "./types.js";

type Context = { principal: Principal; requestId: string };
type Tx = Parameters<Parameters<Database["transaction"]>[0]>[0];
function compactResponses(occurrence: RitualOccurrence): RitualOccurrence {
  occurrence.responses = [
    ...new Map(occurrence.responses.map((response) => [response.stepId, response])).values(),
  ];
  return occurrence;
}

export function createRitualService({ db, now }: { db: Database; now: () => Date }) {
  async function locked<T>(context: Context, run: (tx: Tx) => Promise<T>): Promise<T> {
    return db.transaction(async (tx) => {
      const [owner] = await tx
        .select({ id: users.id })
        .from(users)
        .where(eq(users.id, context.principal.userId))
        .for("update");
      if (!owner) throw new AppError("not_found", "Account was not found.");
      return run(tx);
    });
  }
  /**
   * A new link, a changed link or a linked step whose kind changed must name the owner's active,
   * non-sensitive tracker of a matching kind. Ritual reads don't enforce tracker sensitivity yet,
   * so a sensitive tracker can't be linked until they do.
   */
  async function validateTrackerLinks(
    tx: Tx,
    context: Context,
    steps: readonly RitualStep[],
    previous: readonly RitualStep[],
  ) {
    const changed = steps.filter((step) => {
      const prior = previous.find((entry) => entry.id === step.id);
      return step.trackerId && (prior?.trackerId !== step.trackerId || prior.kind !== step.kind);
    });
    if (!changed.length) return;
    const rows = await tx
      .select()
      .from(trackerDefinitions)
      .where(eq(trackerDefinitions.userId, context.principal.userId));
    for (const step of changed) {
      const tracker = rows.find((row) => row.id === step.trackerId);
      const matches =
        step.kind === "checkbox"
          ? tracker?.kind === "yes_no"
          : tracker !== undefined && !["yes_no", "text"].includes(tracker.kind);
      if (!tracker || tracker.archivedAt || !matches)
        throw new AppError(
          "invalid_request",
          "Link a checkbox to a yes/no tracker and a number to a numeric tracker.",
        );
      if (tracker.sensitive || tracker.historicalSensitive)
        throw new AppError("invalid_request", "A private tracker can't be linked to a chart yet.");
    }
  }
  /**
   * A confirmed answer to a tracker-linked step is logged once per owner, occurrence and step,
   * in the same transaction. Edits correct the same observation; drafts never log. An archived
   * or removed tracker stops new logs without blocking the ritual.
   */
  async function logTrackedAnswer(
    tx: Tx,
    context: Context,
    occurrence: RitualOccurrence,
    step: RitualStep,
    response: RitualResponse,
  ) {
    if (!step.trackerId || !response.submitted) return;
    const ownerId = context.principal.userId;
    const [tracker] = await tx
      .select()
      .from(trackerDefinitions)
      .where(
        and(eq(trackerDefinitions.userId, ownerId), eq(trackerDefinitions.id, step.trackerId)),
      );
    if (!tracker || tracker.archivedAt || tracker.sensitive || tracker.historicalSensitive) return;
    const definition = {
      id: tracker.id,
      kind: tracker.kind,
      unit: tracker.unit,
      sensitive: tracker.sensitive,
      historicalSensitive: tracker.historicalSensitive,
    };
    try {
      await applyStoredObservation(
        tx,
        chartObservation({
          ownerId,
          occurrenceId: occurrence.id,
          stepId: step.id,
          sourceRevision: occurrence.revision,
          definition,
          actorId: ownerId,
          timeZone: occurrence.definition.timeZone,
          response,
          ...(tracker.kind === "yes_no" ? { explicitYesNo: true as const } : {}),
        }),
        {
          ownerId,
          actorId: ownerId,
          writableTrackerIds: [tracker.id],
          sensitiveTrackerIds: [tracker.id],
        },
      );
    } catch (error) {
      const message = error instanceof Error ? error.message : "";
      // An archive committed after the check above stops the log, never the ritual answer.
      if (message === "Tracker write denied") return;
      throw new AppError(
        message.includes("conflict") || message.includes("stale") ? "conflict" : "invalid_request",
        "This answer can't be logged to its tracker.",
      );
    }
  }
  async function definitions(tx: Tx, context: Context) {
    const userId = context.principal.userId;
    const [owner] = await tx
      .select({ timeZone: users.planningTimezone })
      .from(users)
      .where(eq(users.id, userId));
    const records = await tx
      .select()
      .from(ritualDefinitions)
      .where(eq(ritualDefinitions.userId, userId));
    const result: RitualDefinition[] = [];
    for (const record of records) {
      const before = record.data;
      if (!owner || before.timeZone === owner.timeZone) {
        result.push(before);
        continue;
      }
      // Profile owns the schedule zone. Preserve historical occurrence snapshots;
      // the revised schedule begins at the next boundary after this change.
      const updated = {
        ...before,
        timeZone: owner.timeZone,
        revision: before.revision + 1,
        enabledAt: new Date(now().getTime() + 1).toISOString(),
      };
      await tx
        .update(ritualDefinitions)
        .set({ data: updated })
        .where(and(eq(ritualDefinitions.id, record.id), eq(ritualDefinitions.userId, userId)));
      await tx
        .insert(ritualDefinitionRevisions)
        .values({ userId, ritualId: record.id, revision: updated.revision, data: updated });
      await tx.insert(auditEvents).values(
        auditValues({
          ...context,
          action: "ritual.definition_zone_changed",
          entityType: "ritual",
          entityId: updated.id,
          before: {
            revision: before.revision,
            timeZone: before.timeZone,
            enabledAt: before.enabledAt,
          },
          after: {
            revision: updated.revision,
            timeZone: updated.timeZone,
            enabledAt: updated.enabledAt,
            source: "profile",
            requestId: context.requestId,
          },
        }),
      );
      result.push(updated);
    }
    if (result.some((definition, index) => definition.revision !== records[index]?.data.revision)) {
      const pending = await tx
        .select()
        .from(ritualOccurrences)
        .where(
          and(
            eq(ritualOccurrences.userId, userId),
            sql`${ritualOccurrences.data}->>'status' = 'pending'`,
          ),
        );
      for (const record of pending) {
        const open = record.data;
        const next = upcomingRitualWindows(result, now().toISOString()).find(
          (window) =>
            window.ritualId !== open.ritualId ||
            window.scheduledLocalDate !== open.scheduledLocalDate,
        );
        if (next && next.dueAt !== open.expiresAt) {
          await persist(
            tx,
            { ...open, expiresAt: next.dueAt, revision: open.revision + 1 },
            userId,
          );
          await tx.insert(auditEvents).values(
            auditValues({
              ...context,
              action: "ritual.occurrence_expiry_changed",
              entityType: "ritual_occurrence",
              entityId: open.id,
              before: { revision: open.revision, expiresAt: open.expiresAt },
              after: {
                revision: open.revision + 1,
                expiresAt: next.dueAt,
                source: "profile",
                requestId: context.requestId,
              },
            }),
          );
        }
      }
    }
    return result;
  }
  async function persist(tx: Tx, occurrence: RitualOccurrence, userId: string) {
    await tx
      .update(ritualOccurrences)
      .set({ data: occurrence })
      .where(and(eq(ritualOccurrences.id, occurrence.id), eq(ritualOccurrences.userId, userId)));
  }
  async function reconcile(
    tx: Tx,
    context: Context,
  ): Promise<{ state: RitualState; occurrences: RitualOccurrence[] }> {
    const userId = context.principal.userId;
    const defs = await definitions(tx, context);
    const instant = now().toISOString();
    let window = currentRitualWindow(defs, instant);
    const occurrences = (
      await tx
        .select()
        .from(ritualOccurrences)
        .where(
          and(
            eq(ritualOccurrences.userId, userId),
            or(
              gte(ritualOccurrences.dueAt, new Date(now().getTime() - 7 * 86400000)),
              sql`${ritualOccurrences.data}->>'status' = 'pending'`,
            ),
          ),
        )
    ).map((r) => r.data);
    // Configuration changes may remove the latest boundary from the schedule.
    // Never reopen an earlier boundary after cancelling or settling a newer one.
    if (
      window &&
      occurrences.some((occurrence) => Date.parse(occurrence.dueAt) > Date.parse(window!.dueAt))
    )
      window = null;
    for (const occurrence of occurrences) {
      const responseCount = occurrence.responses.length;
      compactResponses(occurrence);
      if (occurrence.responses.length !== responseCount) await persist(tx, occurrence, userId);
      if (occurrence.status !== "pending") continue;
      const def = defs.find((d) => d.id === occurrence.ritualId);
      if (!def?.enabled) {
        occurrence.status = "cancelled_configuration";
      } else if (
        occurrence.expiresAt <= instant ||
        (window &&
          window.dueAt > occurrence.dueAt &&
          (window.ritualId !== occurrence.ritualId ||
            window.scheduledLocalDate !== occurrence.scheduledLocalDate))
      ) {
        occurrence.status = "missed";
      } else continue;
      occurrence.revision++;
      occurrence.settledAt = instant;
      await persist(tx, occurrence, userId);
    }
    const pending = occurrences
      .filter((o) => o.status === "pending")
      .sort((a, b) => b.dueAt.localeCompare(a.dueAt))[0];
    let current =
      pending ??
      (window
        ? (occurrences.find(
            (o) =>
              o.ritualId === window.ritualId && o.scheduledLocalDate === window.scheduledLocalDate,
          ) ?? null)
        : null);
    if (window && !current) {
      const definition = ritualDefinitionForDate(
        defs.find((d) => d.id === window.ritualId)!,
        window.scheduledLocalDate,
      );
      current = {
        ...window,
        id: occurrenceId(userId, window.ritualId, window.scheduledLocalDate),
        definition,
        status: definition.steps.length ? "pending" : "completed",
        revision: 1,
        settledAt: definition.steps.length ? null : window.dueAt,
        responses: [],
        actions: [],
      };
      await tx.insert(ritualOccurrences).values({
        id: current.id,
        userId,
        ritualId: current.ritualId,
        localDate: current.scheduledLocalDate,
        dueAt: new Date(current.dueAt),
        data: current,
      });
      occurrences.push(current);
    }
    const history = current
      ? await tx
          .select({
            scheduledLocalDate: ritualOccurrences.localDate,
            status: sql<RitualOccurrence["status"]>`${ritualOccurrences.data}->>'status'`,
            hasSteps: sql<boolean>`jsonb_array_length(${ritualOccurrences.data}->'definition'->'steps') > 0`,
          })
          .from(ritualOccurrences)
          .where(
            and(
              eq(ritualOccurrences.userId, userId),
              eq(ritualOccurrences.ritualId, current.ritualId),
            ),
          )
      : [];
    const state: RitualState = {
      definitions: defs,
      upcoming: upcomingRitualWindows(defs, instant).map((window) => {
        const definition = ritualDefinitionForDate(
          defs.find((d) => d.id === window.ritualId)!,
          window.scheduledLocalDate,
        );
        return {
          ...window,
          id: occurrenceId(userId, window.ritualId, window.scheduledLocalDate),
          definition,
          status: definition.steps.length ? ("pending" as const) : ("completed" as const),
          revision: 1,
          settledAt: definition.steps.length ? null : window.dueAt,
          responses: [],
          actions: [],
        };
      }),
      current,
      serverNow: instant,
      streakCount: current
        ? ritualStreakCount(
            defs.find((d) => d.id === current.ritualId) ?? current.definition,
            current,
            history,
          )
        : 0,
      syncStatus: "saved",
    };
    return { state, occurrences };
  }
  function occurrenceId(userId: string, ritualId: string, date: string) {
    const hash = createHash("sha256").update(`${userId}/${ritualId}/${date}`).digest("hex");
    return `${hash.slice(0, 8)}-${hash.slice(8, 12)}-5${hash.slice(13, 16)}-a${hash.slice(17, 20)}-${hash.slice(20, 32)}`;
  }
  async function previous<T>(
    tx: Tx,
    context: Context,
    requestId: string,
    input: unknown,
  ): Promise<T | undefined> {
    const [row] = await tx
      .select()
      .from(ritualRequests)
      .where(
        and(
          eq(ritualRequests.userId, context.principal.userId),
          eq(ritualRequests.requestId, requestId),
        ),
      );
    if (!row) return undefined;
    if (row.fingerprint !== hash(input))
      throw new AppError("conflict", "This request ID was already used for another action.");
    if (row.result === null)
      throw new AppError(
        "conflict",
        "This saved reply was removed after ritual data deletion. Refresh before continuing.",
      );
    const receipt = row.result as {
      receiptVersion?: number;
      kind?: "definition" | "state" | "action";
      revision?: number;
      result?: Omit<RitualActionResult, "state">;
    };
    // Older locally created records remain readable until deletion tombstones them.
    if (receipt.receiptVersion !== 1) return row.result as T;
    if (receipt.kind === "definition") {
      const [version] = await tx
        .select()
        .from(ritualDefinitionRevisions)
        .where(
          and(
            eq(ritualDefinitionRevisions.userId, context.principal.userId),
            eq(ritualDefinitionRevisions.ritualId, row.ritualId),
            eq(ritualDefinitionRevisions.revision, receipt.revision!),
          ),
        );
      if (!version) throw new AppError("conflict", "This ritual version is no longer available.");
      return version.data as T;
    }
    const { state } = await reconcile(tx, context);
    return (receipt.kind === "state" ? state : { ...receipt.result, state }) as T;
  }
  function hash(input: unknown) {
    return createHash("sha256").update(JSON.stringify(input)).digest("hex");
  }
  async function remember(
    tx: Tx,
    context: Context,
    ritualId: string,
    requestId: string,
    input: unknown,
    result: RitualDefinition | RitualState | RitualActionResult,
    operation: string,
    occurrenceId?: string,
  ) {
    let receipt: unknown;
    if ("outcome" in result) {
      const { state: _state, ...outcome } = result;
      receipt = { receiptVersion: 1, kind: "action", result: outcome };
    } else if ("current" in result) {
      receipt = { receiptVersion: 1, kind: "state" };
    } else {
      receipt = { receiptVersion: 1, kind: "definition", revision: result.revision };
    }
    await tx.insert(ritualRequests).values({
      userId: context.principal.userId,
      ritualId,
      requestId,
      fingerprint: hash(input),
      result: receipt,
    });
    await tx.insert(auditEvents).values(
      auditValues({
        ...context,
        action: `ritual.${operation}`,
        entityType: "ritual",
        entityId: ritualId,
        before: null,
        after: {
          requestId,
          ...(occurrenceId ? { occurrenceId } : {}),
          ...("outcome" in result ? { outcome: result.outcome } : {}),
        },
      }),
    );
  }
  function findOccurrence(occurrences: RitualOccurrence[], id: string) {
    const o = occurrences.find((o) => o.id === id);
    if (!o) throw new AppError("not_found", "Ritual occurrence was not found.");
    return o;
  }
  function fresh(occurrence: RitualOccurrence, expectedRevision: number) {
    if (occurrence.status !== "pending" || occurrence.revision !== expectedRevision)
      throw new AppError("conflict", "This ritual changed. Refresh before continuing.");
  }
  return {
    async current(context: Context) {
      return locked(context, async (tx) => (await reconcile(tx, context)).state);
    },
    async list(context: Context) {
      return locked(context, (tx) => definitions(tx, context));
    },
    async saveDefinition(
      id: string,
      input: RitualDefinitionInput,
      context: Context,
    ): Promise<RitualDefinition> {
      return locked(context, async (tx) => {
        const replay = await previous<RitualDefinition>(tx, context, input.requestId, input);
        if (replay) return replay;
        const defs = await definitions(tx, context),
          before = defs.find((d) => d.id === id);
        const [owner] = await tx
          .select({ timeZone: users.planningTimezone })
          .from(users)
          .where(eq(users.id, context.principal.userId));
        if (owner && input.timeZone !== owner.timeZone)
          throw new AppError(
            "invalid_request",
            "Rituals use your profile time zone. Refresh before saving.",
          );
        if (input.expectedRevision !== (before?.revision ?? 0))
          throw new AppError("conflict", "Ritual settings changed. Refresh before saving.");
        const settings = normalizeRitualDefinitionInput(input);
        await validateTrackerLinks(tx, context, settings.steps, before?.steps ?? []);
        const others = defs.filter((d) => d.id !== id);
        if (settings.template && others.some((d) => d.template === settings.template))
          throw new AppError("conflict", "You already have this ritual. Refresh before saving.");
        if (settings.enabled && others.filter((d) => d.enabled).length >= ritualMaximumEnabled)
          throw new AppError(
            "invalid_request",
            `Up to ${ritualMaximumEnabled} rituals can be on at once. Turn one off first.`,
          );
        if (
          settings.enabled &&
          settings.trigger === "schedule" &&
          others.some((d) => d.enabled && d.trigger === "schedule" && d.time === settings.time)
        )
          throw new AppError(
            "invalid_request",
            "Another ritual is due at this time. Choose a different minute.",
          );
        const zoneChanges = others
          .filter((d) => d.timeZone !== input.timeZone)
          .map((d) => ({
            ...d,
            timeZone: input.timeZone,
            revision: d.revision + 1,
            enabledAt: new Date(now().getTime() + 1).toISOString(),
          }));
        const { requestId } = input;
        let enabledAt =
          before?.enabledAt ??
          localDateTimeToUtc(localDateAt(now(), input.timeZone), 0, input.timeZone).toISOString();
        const scheduleChanged =
          before !== undefined &&
          (before.time !== settings.time ||
            before.timeZone !== settings.timeZone ||
            before.enabled !== settings.enabled ||
            before.trigger !== settings.trigger ||
            before.windowEnds !== settings.windowEnds);
        // Reconcile the old schedule first so changing a time cannot rewrite the
        // occurrence already open, even when no client loaded it yet today.
        const open = defs.length ? (await reconcile(tx, context)).state.current : null;
        if (before && !before.enabled && input.enabled) enabledAt = now().toISOString();
        if (before && (before.time !== input.time || before.timeZone !== input.timeZone))
          enabledAt = new Date(now().getTime() + 1).toISOString();
        const definition: RitualDefinition = {
          ...settings,
          id,
          revision: (before?.revision ?? 0) + 1,
          enabledAt,
        };
        const columns = {
          owner: definition.owner,
          template: definition.template,
          trigger: definition.trigger,
          eventKind: definition.eventKind,
          windowEnds: definition.windowEnds,
          notify: definition.notify,
          liveActivity: definition.liveActivity,
        };
        if (before)
          await tx
            .update(ritualDefinitions)
            .set({ ...columns, data: definition })
            .where(
              and(
                eq(ritualDefinitions.id, before.id),
                eq(ritualDefinitions.userId, context.principal.userId),
              ),
            );
        else
          await tx.insert(ritualDefinitions).values({
            id: definition.id,
            userId: context.principal.userId,
            ...columns,
            data: definition,
          });
        await tx.insert(ritualDefinitionRevisions).values({
          userId: context.principal.userId,
          ritualId: definition.id,
          revision: definition.revision,
          data: definition,
        });
        // A ritual time zone is shared. Update the other definition in the same
        // owner-locked transaction while retaining every existing occurrence.
        for (const changed of zoneChanges) {
          await tx
            .update(ritualDefinitions)
            .set({ data: changed })
            .where(
              and(
                eq(ritualDefinitions.id, changed.id),
                eq(ritualDefinitions.userId, context.principal.userId),
              ),
            );
          await tx.insert(ritualDefinitionRevisions).values({
            userId: context.principal.userId,
            ritualId: changed.id,
            revision: changed.revision,
            data: changed,
          });
          const previous = defs.find((d) => d.id === changed.id)!;
          await tx.insert(auditEvents).values(
            auditValues({
              ...context,
              action: "ritual.definition_zone_changed",
              entityType: "ritual",
              entityId: changed.id,
              before: {
                revision: previous.revision,
                timeZone: previous.timeZone,
                enabledAt: previous.enabledAt,
              },
              after: {
                revision: changed.revision,
                timeZone: changed.timeZone,
                enabledAt: changed.enabledAt,
                requestId,
              },
            }),
          );
        }
        if ((scheduleChanged || zoneChanges.length) && open?.status === "pending") {
          const updated = [
            ...defs
              .filter((d) => d.id !== definition.id)
              .map((d) => zoneChanges.find((changed) => changed.id === d.id) ?? d),
            definition,
          ];
          const next = upcomingRitualWindows(updated, now().toISOString()).find(
            (window) =>
              window.ritualId !== open.ritualId ||
              window.scheduledLocalDate !== open.scheduledLocalDate,
          );
          if (next && next.dueAt !== open.expiresAt) {
            const beforeExpiry = { revision: open.revision, expiresAt: open.expiresAt };
            open.expiresAt = next.dueAt;
            open.revision++;
            await persist(tx, open, context.principal.userId);
            await tx.insert(auditEvents).values(
              auditValues({
                ...context,
                action: "ritual.occurrence_expiry_changed",
                entityType: "ritual_occurrence",
                entityId: open.id,
                before: beforeExpiry,
                after: { revision: open.revision, expiresAt: open.expiresAt, requestId },
              }),
            );
          }
        }
        await reconcile(tx, context);
        await remember(
          tx,
          context,
          definition.id,
          requestId,
          input,
          definition,
          "definition_saved",
        );
        return definition;
      });
    },
    async saveResponse(
      id: string,
      stepId: string,
      input: RitualResponseInput,
      context: Context,
    ): Promise<RitualState> {
      return locked(context, async (tx) => {
        const payload = { id, stepId, ...input };
        const replay = await previous<RitualState>(tx, context, input.requestId, payload);
        if (replay) return replay;
        const { state, occurrences } = await reconcile(tx, context);
        const occurrence = findOccurrence(occurrences, id);
        fresh(occurrence, input.expectedRevision);
        const step = occurrence.definition.steps.find((s) => s.id === stepId);
        if (!step) throw new AppError("invalid_request", "This step is not part of the ritual.");
        if (
          step.kind === "checkbox"
            ? typeof input.value !== "boolean"
            : typeof input.value !== "string"
        )
          throw new AppError("invalid_request", "The answer type does not match the step.");
        if (step.kind !== "checkbox" && input.submitted && !ritualAnswerIsValid(step, input.value))
          throw new AppError("invalid_request", "Enter a valid answer before submitting.");
        const response = {
          id: randomUUID(),
          requestId: input.requestId,
          stepId,
          value: input.value,
          submitted: input.submitted,
          observedAt: input.observedAt,
          recordedAt: now().toISOString(),
        };
        occurrence.responses = occurrence.responses.filter(
          (previous) => previous.stepId !== stepId,
        );
        occurrence.responses.push(response);
        occurrence.revision++;
        await tx.insert(ritualResponses).values({
          id: response.id,
          userId: context.principal.userId,
          occurrenceId: id,
          requestId: input.requestId,
          data: response,
        });
        await logTrackedAnswer(tx, context, occurrence, step, response);
        // A ritual finishes by itself once every step, optional ones included, is answered.
        // Show steps left unread hold it open only for a client that can tick them.
        const unread =
          (input.tracksReading || ritualStepType(step) === "show") &&
          occurrence.definition.steps.some(
            (other) =>
              ritualStepType(other) === "show" &&
              !occurrence.responses.some(
                (row) => row.stepId === other.id && row.submitted && row.value === true,
              ),
          );
        const finished = input.submitted && !unread && ritualIsFullyAnswered(occurrence);
        if (finished) {
          const action: RitualAction = {
            id: randomUUID(),
            requestId: input.requestId,
            deviceId: input.deviceId,
            kind: "complete_applied",
            observedAt: input.observedAt,
            recordedAt: now().toISOString(),
            count: 0,
            outcome: "applied",
          };
          occurrence.actions.push(action);
          await tx.insert(ritualActions).values({
            id: action.id,
            userId: context.principal.userId,
            occurrenceId: id,
            requestId: input.requestId,
            kind: action.kind,
            data: action,
          });
          occurrence.status = "completed";
          occurrence.settledAt = action.recordedAt;
          occurrence.revision++;
        }
        await persist(tx, occurrence, context.principal.userId);
        const result = finished ? (await reconcile(tx, context)).state : state;
        await remember(
          tx,
          context,
          occurrence.ritualId,
          input.requestId,
          payload,
          result,
          finished ? "completed_by_answers" : "response_saved",
          id,
        );
        return result;
      });
    },
    async act(id: string, input: RitualActionInput, context: Context): Promise<RitualActionResult> {
      return locked(context, async (tx) => {
        const payload = { id, ...input };
        const replay = await previous<RitualActionResult>(tx, context, input.requestId, payload);
        if (replay) return replay;
        const { state, occurrences } = await reconcile(tx, context);
        const occurrence = findOccurrence(occurrences, id);
        const instant = now().toISOString();
        async function event(kind: RitualAction["kind"], outcome: RitualAction["outcome"]) {
          const action: RitualAction = {
            id: randomUUID(),
            requestId: input.requestId,
            deviceId: input.deviceId,
            kind,
            observedAt: input.observedAt,
            recordedAt: instant,
            count: 0,
            outcome,
          };
          occurrence.actions.push(action);
          await tx.insert(ritualActions).values({
            id: action.id,
            userId: context.principal.userId,
            occurrenceId: id,
            requestId: input.requestId,
            kind,
            data: action,
          });
        }
        const current = occurrence.revision === input.expectedRevision;
        const pending = current && occurrence.status === "pending";
        let applied = false;
        if (input.kind === "skip") await event("skip_pressed", pending ? "pending" : "rejected");
        if (pending && input.kind === "complete" && ritualCanFinish(occurrence)) {
          const optional = unfinishedOptionalRitualSteps(occurrence);
          if (input.optionalReminderAt && optional.length) {
            const requestedAt = Date.parse(input.optionalReminderAt);
            const observedAt = Date.parse(input.observedAt);
            if (
              !Number.isFinite(requestedAt) ||
              requestedAt <= observedAt ||
              requestedAt > observedAt + 26 * 3600000
            ) {
              throw new AppError("invalid_request", "Choose a reminder time within the next day.");
            }
            // A queued completion may synchronize after the chosen time. Preserve
            // the follow-up by making it due shortly after acceptance, never in the past.
            const dueAt = new Date(Math.max(requestedAt, now().getTime() + 60000));
            const reminderIds: string[] = [];
            const activeReminder = (
              await readActiveReminderPreferences(tx, context.principal.userId)
            ).defaultReminderActiveReminder;
            for (const step of optional) {
              const reminderId = randomUUID();
              await tx.insert(reminders).values({
                id: reminderId,
                activeReminder,
                userId: context.principal.userId,
                title: step.label,
                kind: "reminder",
                dueAt,
                timezone: occurrence.timeZone,
                notes: `${occurrence.definition.title} · ${occurrence.scheduledLocalDate}`,
              });
              await tx.insert(auditEvents).values(
                auditValues({
                  ...context,
                  action: "reminder.created",
                  entityType: "reminder",
                  entityId: reminderId,
                  before: null,
                  after: {
                    occurrenceId: occurrence.id,
                    dueAt: dueAt.toISOString(),
                    source: "ritual",
                    activeReminder,
                  },
                }),
              );
              reminderIds.push(reminderId);
            }
            occurrence.optionalFollowUp = {
              dueAt: dueAt.toISOString(),
              stepIds: optional.map((step) => step.id),
              reminderIds,
            };
          }
          await event("complete_applied", "applied");
          occurrence.status = "completed";
          occurrence.settledAt = instant;
          applied = true;
        } else if (pending && input.kind === "skip") {
          await event("skip_applied", "applied");
          occurrence.status = "skipped";
          occurrence.settledAt = instant;
          applied = true;
        } else if (
          current &&
          input.kind === "undo_skip" &&
          occurrence.status === "skipped" &&
          Date.parse(occurrence.expiresAt) > Date.parse(instant) &&
          occurrence.settledAt !== null &&
          // Undo follows the toast; allow for a slow network after its ten seconds.
          Date.parse(instant) - Date.parse(occurrence.settledAt) <= ritualSkipUndoMs + 50_000
        ) {
          await event("skip_undone", "applied");
          occurrence.status = "pending";
          occurrence.settledAt = null;
          applied = true;
        }
        occurrence.revision++;
        await persist(tx, occurrence, context.principal.userId);
        const result: RitualActionResult = {
          outcome: applied ? "applied" : "conflict",
          state: applied ? (await reconcile(tx, context)).state : state,
        };
        await remember(
          tx,
          context,
          occurrence.ritualId,
          input.requestId,
          payload,
          result,
          input.kind,
          id,
        );
        return result;
      });
    },
    async history(
      context: Context,
      query: {
        limit: number;
        cursor?: string | undefined;
        ritualId?: string | undefined;
        dateFrom?: string | undefined;
        dateTo?: string | undefined;
        status?: RitualOccurrence["status"] | undefined;
        search?: string | undefined;
        sort?: "newest" | "oldest" | undefined;
      },
    ) {
      return locked(context, async (tx) => {
        await reconcile(tx, context);
        const [cursorTime, cursorId] = query.cursor?.split("|") ?? [];
        const oldest = query.sort === "oldest";
        const compare = oldest ? gt : lt;
        const order = oldest ? asc : desc;
        const term = query.search?.trim().replace(/[\\%_]/g, "\\$&");
        const pattern = `%${term}%`;
        const scope = and(
          eq(ritualOccurrences.userId, context.principal.userId),
          query.ritualId ? eq(ritualOccurrences.ritualId, query.ritualId) : undefined,
          query.dateFrom ? gte(ritualOccurrences.localDate, query.dateFrom) : undefined,
          query.dateTo ? lte(ritualOccurrences.localDate, query.dateTo) : undefined,
          query.status ? sql`${ritualOccurrences.data}->>'status' = ${query.status}` : undefined,
          term
            ? or(
                sql`${ritualOccurrences.data}->'definition'->>'title' ILIKE ${pattern}`,
                sql`EXISTS (SELECT 1 FROM jsonb_array_elements(${ritualOccurrences.data}->'definition'->'steps') step WHERE step->>'label' ILIKE ${pattern})`,
                sql`EXISTS (SELECT 1 FROM jsonb_array_elements(${ritualOccurrences.data}->'responses') response WHERE response->>'value' ILIKE ${pattern})`,
                sql`${ritualOccurrences.localDate} ILIKE ${pattern}`,
              )
            : undefined,
        );
        const [aggregate] = await tx
          .select({ total: sql<number>`count(*)::int` })
          .from(ritualOccurrences)
          .where(scope);
        const rows = await tx
          .select()
          .from(ritualOccurrences)
          .where(
            and(
              scope,
              cursorTime
                ? or(
                    compare(ritualOccurrences.dueAt, new Date(cursorTime)),
                    cursorId
                      ? and(
                          eq(ritualOccurrences.dueAt, new Date(cursorTime)),
                          compare(ritualOccurrences.id, cursorId),
                        )
                      : undefined,
                  )
                : undefined,
            ),
          )
          .orderBy(order(ritualOccurrences.dueAt), order(ritualOccurrences.id))
          .limit(query.limit + 1);
        return {
          total: aggregate?.total ?? 0,
          items: rows.slice(0, query.limit).map((r) => compactResponses(r.data)),
          nextCursor:
            rows.length > query.limit
              ? `${rows[query.limit - 1]!.dueAt.toISOString()}|${rows[query.limit - 1]!.id}`
              : null,
        };
      });
    },
    async export(context: Context) {
      return locked(context, async (tx) => {
        await reconcile(tx, context);
        const ledger = await tx
          .select()
          .from(ritualResponses)
          .where(eq(ritualResponses.userId, context.principal.userId))
          .orderBy(
            sql`${ritualResponses.data}->>'recordedAt'`,
            sql`${ritualResponses.data}->>'observedAt'`,
            ritualResponses.id,
          );
        const responses = new Map<string, RitualResponse[]>();
        for (const row of ledger) {
          const entries = responses.get(row.occurrenceId) ?? [];
          entries.push(row.data);
          responses.set(row.occurrenceId, entries);
        }
        return {
          definitions: await definitions(tx, context),
          occurrences: (
            await tx
              .select()
              .from(ritualOccurrences)
              .where(eq(ritualOccurrences.userId, context.principal.userId))
          ).map(({ data }) => {
            const entries = responses.get(data.id) ?? [];
            // Keep snapshots from older local data readable, and put each latest
            // response last even if multiple corrections share a millisecond.
            const latest = new Map(data.responses.map((response) => [response.stepId, response]));
            const latestIds = new Set([...latest.values()].map((response) => response.id));
            return {
              ...data,
              responses: [
                ...entries.filter((response) => !latestIds.has(response.id)),
                ...latest.values(),
              ],
            };
          }),
        };
      });
    },
    async deleteData(id: string, context: Context) {
      await locked(context, async (tx) => {
        const defs = await definitions(tx, context);
        const def = defs.find((d) => d.id === id);
        if (!def) throw new AppError("not_found", "Ritual was not found.");
        const { occurrences } = await reconcile(tx, context);
        const latest = occurrences.toSorted((a, b) => Date.parse(b.dueAt) - Date.parse(a.dueAt))[0];
        if (latest?.ritualId === def.id) {
          // Deletion removes its history too. Retain only a schedule cutoff on
          // remaining definitions so an older boundary cannot be resurrected.
          for (const remaining of defs.filter(
            (entry) =>
              entry.id !== def.id && Date.parse(entry.enabledAt) < Date.parse(latest.dueAt),
          )) {
            const next = {
              ...remaining,
              revision: remaining.revision + 1,
              enabledAt: latest.dueAt,
            };
            await tx
              .update(ritualDefinitions)
              .set({ data: next })
              .where(
                and(
                  eq(ritualDefinitions.userId, context.principal.userId),
                  eq(ritualDefinitions.id, next.id),
                ),
              );
            await tx.insert(ritualDefinitionRevisions).values({
              userId: context.principal.userId,
              ritualId: next.id,
              revision: next.revision,
              data: next,
            });
          }
        }
        // Answers logged to trackers are copies of this ritual's answers; delete them too.
        const removed = await tx
          .select({ id: ritualOccurrences.id })
          .from(ritualOccurrences)
          .where(
            and(
              eq(ritualOccurrences.userId, context.principal.userId),
              eq(ritualOccurrences.ritualId, def.id),
            ),
          );
        await deleteChartObservations(
          tx,
          context.principal.userId,
          removed.map((row) => row.id),
        );
        await tx
          .delete(ritualDefinitions)
          .where(
            and(
              eq(ritualDefinitions.id, def.id),
              eq(ritualDefinitions.userId, context.principal.userId),
            ),
          );
        // Only legacy snapshots can contain another ritual’s private answers. Compact
        // receipts retain the other ritual’s retry identity without copying private state.
        await tx
          .update(ritualRequests)
          .set({ result: sql`'null'::jsonb` })
          .where(
            and(
              eq(ritualRequests.userId, context.principal.userId),
              sql`coalesce(${ritualRequests.result}->>'receiptVersion', '') <> '1'`,
            ),
          );
        await tx.insert(auditEvents).values(
          auditValues({
            ...context,
            action: "ritual.deleted",
            entityType: "ritual",
            entityId: def.id,
            before: null,
            after: null,
          }),
        );
      });
    },
  };
}
