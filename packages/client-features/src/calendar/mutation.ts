import { ApiClientError } from "@personal-os/api-client";
import type { CalendarEvent, UpdateEventInput } from "@personal-os/domain";
import type { CalendarOccurrenceTarget } from "./occurrence.js";

/*
 * Calendar write outcomes shared by the web and Expo clients (NOH-150). One classification of a
 * failed event write and one mapping to the Sonner notice both apps show, so the two renderers
 * say the same thing about the person's real calendar.
 */

/**
 * Why an event write did not report success.
 * - `rejected`: the API refused it; nothing changed (includes a provider's definitive refusal).
 * - `conflict`: the event or one of its busy blocks changed since it was read.
 * - `gone`: the event no longer exists.
 * - `landed`: every provider effect completed; only nohmi's own record of it is missing.
 * - `partial`: some provider effects completed and others were refused or never ran, so the
 *   calendars disagree and no sync will finish the rest.
 * - `uncertain`: the connection or server failed; the calendar may or may not have changed.
 *
 * The server's provider-effect ledger is not an idempotency record: a repeat of a save whose
 * provider effect landed but whose local commit failed passes the revision check and reaches
 * the provider again. So nothing but `rejected` may be sent again from the same draft.
 */
export type CalendarWriteFailure =
  | "rejected"
  | "conflict"
  | "gone"
  | "landed"
  | "partial"
  | "uncertain";

const detailsOf = (error: ApiClientError) =>
  (error.details && typeof error.details === "object" ? error.details : {}) as Record<
    string,
    unknown
  >;

const listed = (details: Record<string, unknown>, key: string) =>
  Array.isArray(details[key]) ? (details[key] as unknown[]) : [];

/**
 * Whether the provider is known to have applied `action` although the request failed. Only
 * when no planned effect is still pending or indeterminate: a plan that stopped part way is
 * `partial`, not applied.
 */
export function providerApplied(error: unknown, action: "create" | "update" | "delete") {
  if (!(error instanceof ApiClientError)) return false;
  const details = detailsOf(error);
  if (listed(details, "pendingEffects").length || listed(details, "indeterminateEffects").length)
    return false;
  const partial = { create: "created", update: "updated", delete: "deleted" }[action];
  const completed = listed(details, "completedEffects");
  return (
    details.partialEffect === `provider_event_${partial}` ||
    (completed.length > 0 &&
      completed.every((effect) => (effect as { action?: unknown } | null)?.action === action))
  );
}

/** Some provider effects completed while others are still pending: the calendars disagree. */
function providerPartlyApplied(error: unknown) {
  if (!(error instanceof ApiClientError)) return false;
  const details = detailsOf(error);
  return (
    listed(details, "completedEffects").length > 0 &&
    listed(details, "pendingEffects").length > 0 &&
    listed(details, "indeterminateEffects").length === 0
  );
}

/**
 * Classifies a failed event write. A refusal from the API is certain; a lost connection or a
 * server or provider failure may have changed the calendar anyway, and so may a refusal that
 * arrives after part of a multi-calendar write reached a provider.
 */
export function classifyCalendarWriteError(
  error: unknown,
  action: "create" | "update" | "delete" = "update",
): CalendarWriteFailure {
  if (error instanceof Error && error.name === "ZodError") return "rejected";
  if (!(error instanceof ApiClientError)) return "uncertain";
  if (providerApplied(error, action)) return "landed";
  if (providerPartlyApplied(error)) return "partial";
  if (error.status >= 500) return "uncertain";
  const details = detailsOf(error);
  const reached = (key: string) => Array.isArray(details[key]) && details[key].length > 0;
  if (
    reached("completedEffects") ||
    reached("indeterminateEffects") ||
    typeof details.partialEffect === "string"
  )
    return "uncertain";
  if (error.status === 409) return "conflict";
  return error.status === 404 ? "gone" : "rejected";
}

/** The API surface an occurrence update needs; both apps' clients satisfy it. */
export type CalendarOccurrenceClient = {
  updateEvent(id: string, input: UpdateEventInput): Promise<CalendarEvent>;
  getEvent(id: string): Promise<CalendarEvent>;
};

export type CalendarOccurrenceUpdateOutcome =
  | { kind: "saved"; event: CalendarEvent }
  /** Another session changed the event. `current` is the reread record, when it could be read. */
  | { kind: "conflict"; current: CalendarEvent | null }
  | { kind: "gone" }
  | { kind: "landed"; error: unknown }
  | { kind: "partial"; error: unknown }
  | { kind: "uncertain"; error: unknown }
  | { kind: "rejected"; error: unknown };

/**
 * Saves an occurrence on the revision it was opened from. A conflict rereads the record so the
 * renderer can offer the current version without discarding the typed draft. Nothing is retried
 * here, and only a definitive refusal leaves the draft sendable: see `CalendarWriteFailure`.
 */
export async function updateCalendarOccurrence(
  client: CalendarOccurrenceClient,
  target: CalendarOccurrenceTarget,
  input: UpdateEventInput,
): Promise<CalendarOccurrenceUpdateOutcome> {
  try {
    return { kind: "saved", event: await client.updateEvent(target.eventId, input) };
  } catch (error) {
    const failure = classifyCalendarWriteError(error, "update");
    if (failure === "conflict") {
      const current = await client.getEvent(target.eventId).catch((reread: unknown) => {
        if (reread instanceof ApiClientError && reread.status === 404) return undefined;
        return null;
      });
      return current === undefined ? { kind: "gone" } : { kind: "conflict", current };
    }
    if (failure === "gone") return { kind: "gone" };
    return { kind: failure, error };
  }
}

/**
 * What the form does with the typed draft after an outcome. Only a confirmed save closes it,
 * and only a definitive refusal leaves it editable for correction. Every other outcome keeps the
 * typed draft but stops saves: sending it again could repeat a provider change (no server
 * idempotency covers that), so the person reloads the event first and saves from what the
 * calendar now has.
 */
export type CalendarDraftDisposition = "close" | "editable" | "locked";

export function calendarDraftDisposition(
  outcome: CalendarOccurrenceUpdateOutcome,
): CalendarDraftDisposition {
  switch (outcome.kind) {
    case "saved":
      return "close";
    case "rejected":
      return "editable";
    default:
      return "locked";
  }
}

export type CalendarWriteNotice = {
  tone: "success" | "error";
  title: string;
  description?: string;
  /**
   * `reload` rereads the event and replaces the draft with what the calendar now has. Offered
   * wherever the draft is locked and the event still exists; the host performs the reread.
   */
  action?: { kind: "reload"; label: "Reload event" };
  /** The toast stays until dismissed: the person has something to decide. */
  persistent: boolean;
};

export type CalendarWriteNoticeOptions = {
  /** End titles with a period (web toast convention; Expo action titles do not). */
  sentence?: boolean;
  /** Host wording for a definitive refusal, from its own error classifier. */
  rejection: (error: unknown) => { title: string; description?: string };
};

/** The loading title shared by both renderers. */
export const calendarOccurrenceSavingTitle = "Saving event…";

export function calendarOccurrenceUpdateNotice(
  outcome: CalendarOccurrenceUpdateOutcome,
  options: CalendarWriteNoticeOptions,
): CalendarWriteNotice {
  const title = (text: string) => (options.sentence ? `${text}.` : text);
  const reload = { kind: "reload", label: "Reload event" } as const;
  switch (outcome.kind) {
    case "saved":
      return { tone: "success", title: title("Event saved"), persistent: false };
    case "conflict":
      return {
        tone: "error",
        title: title("This event changed elsewhere"),
        description: outcome.current
          ? "Your changes are still in the form. Reload the event to see the current version; reloading discards them."
          : "Your changes are still in the form. nohmi couldn’t read the current version yet; reload to try again.",
        action: reload,
        persistent: true,
      };
    case "gone":
      return { tone: "error", title: title("This event is no longer available"), persistent: true };
    case "landed":
      return {
        tone: "error",
        title: title("Waiting for your calendar to confirm"),
        description:
          "Your calendar provider has this change, but nohmi hasn’t recorded it yet. It appears after the next sync.",
        persistent: true,
      };
    case "partial":
      return {
        tone: "error",
        title: title("Only part of this change reached your calendars"),
        description:
          "A sync won’t finish the rest. Your changes are still in the form. Reload the event to see what each calendar has, then save again; reloading discards them.",
        action: reload,
        persistent: true,
      };
    case "uncertain":
      return {
        tone: "error",
        title: title("Couldn’t confirm the event was saved"),
        description:
          "Saving again could repeat the change at your provider. Your changes are still in the form. Reload the event to see what your calendar has; reloading discards them.",
        action: reload,
        persistent: true,
      };
    case "rejected":
      return { tone: "error", ...options.rejection(outcome.error), persistent: true };
  }
}
