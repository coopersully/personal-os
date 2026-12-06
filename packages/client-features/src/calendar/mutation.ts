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
 * - `landed`: the provider has the change but nohmi could not record it yet.
 * - `uncertain`: the connection or server failed; the calendar may or may not have changed.
 */
export type CalendarWriteFailure = "rejected" | "conflict" | "gone" | "landed" | "uncertain";

const detailsOf = (error: ApiClientError) =>
  (error.details && typeof error.details === "object" ? error.details : {}) as Record<
    string,
    unknown
  >;

/** Whether the provider is known to have applied `action` although the request failed. */
export function providerApplied(error: unknown, action: "create" | "update" | "delete") {
  if (!(error instanceof ApiClientError)) return false;
  const details = detailsOf(error);
  const partial = { create: "created", update: "updated", delete: "deleted" }[action];
  return (
    details.partialEffect === `provider_event_${partial}` ||
    (Array.isArray(details.completedEffects) &&
      details.completedEffects.length > 0 &&
      !(Array.isArray(details.indeterminateEffects) && details.indeterminateEffects.length) &&
      details.completedEffects.every(
        (effect) => (effect as { action?: unknown } | null)?.action === action,
      ))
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
  | { kind: "uncertain"; error: unknown }
  | { kind: "rejected"; error: unknown };

/**
 * Saves an occurrence on the revision it was opened from. A conflict rereads the record so the
 * renderer can offer the current version without discarding the typed draft. Nothing is retried
 * here: with the revision attached, a repeat of an applied save is refused as a conflict rather
 * than applied twice.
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
 * What the form does with the typed draft after an outcome. Only a confirmed save closes it.
 * A conflict keeps the draft but stops further saves until the person reloads the event; an
 * unconfirmed or landed result keeps it and waits for the calendar to show what happened. A
 * definitive refusal leaves the draft editable for correction.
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
    // With the revision attached, a repeat after an unknown result is applied once or refused
    // as a conflict, so the draft stays editable for a deliberate retry.
    case "uncertain":
      return "editable";
    default:
      return "locked";
  }
}

export type CalendarWriteNotice = {
  tone: "success" | "error";
  title: string;
  description?: string;
  /** `reload` replaces the draft with the current record; offered only after a conflict. */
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
  switch (outcome.kind) {
    case "saved":
      return { tone: "success", title: title("Event saved"), persistent: false };
    case "conflict":
      return {
        tone: "error",
        title: title("This event changed elsewhere"),
        description: outcome.current
          ? "Your changes are still in the form. Reload the event to see the current version; reloading discards them."
          : "Your changes are still in the form. nohmi couldn’t read the current version yet.",
        ...(outcome.current && { action: { kind: "reload", label: "Reload event" } as const }),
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
    case "uncertain":
      return {
        tone: "error",
        title: title("Couldn’t confirm the event was saved"),
        description:
          "Check your calendar. Saving again is safe: a change that already landed is not applied twice.",
        persistent: true,
      };
    case "rejected":
      return { tone: "error", ...options.rejection(outcome.error), persistent: true };
  }
}
