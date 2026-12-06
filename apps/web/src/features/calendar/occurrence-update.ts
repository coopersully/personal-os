import {
  type CalendarOccurrenceClient,
  type CalendarOccurrenceFields,
  type CalendarOccurrenceTarget,
  type CalendarOccurrenceUpdateOutcome,
  calendarOccurrenceSavingTitle,
  calendarOccurrenceUpdate,
  calendarOccurrenceUpdateNotice,
  updateCalendarOccurrence,
} from "@personal-os/client-features/calendar";
import type { CalendarEvent } from "@personal-os/domain";
import { useQueryClient } from "@tanstack/react-query";
import { useRef, useState } from "react";
import { toast } from "sonner";
import { api } from "../../api";
import { classifyMutationError } from "../../lib/feedback.js";
import { invalidateMaterial } from "../../lib/material-queries.js";

const persistent = { duration: Number.POSITIVE_INFINITY };

/**
 * Saves an edited Calendar occurrence through the shared contract: only the changed fields,
 * conditioned on the revision the dialog opened with, with one Sonner toast from loading to the
 * confirmed outcome. A conflict offers the current version through the toast's Reload action;
 * the dialog keeps the typed draft until the person chooses it.
 */
export function useCalendarOccurrenceUpdate({
  reload,
  transport = api,
}: {
  /** Replaces the draft with the record another session saved. */
  reload: (current: CalendarEvent) => void;
  transport?: CalendarOccurrenceClient;
}) {
  const queryClient = useQueryClient();
  const busy = useRef(false);
  const [pending, setPending] = useState(false);

  async function save(
    target: CalendarOccurrenceTarget,
    before: Pick<CalendarEvent, "location" | "notes">,
    fields: CalendarOccurrenceFields,
  ): Promise<CalendarOccurrenceUpdateOutcome | null> {
    if (busy.current) return null;
    busy.current = true;
    setPending(true);
    const id = toast.loading(calendarOccurrenceSavingTitle);
    try {
      const outcome = await updateCalendarOccurrence(
        transport,
        target,
        calendarOccurrenceUpdate(target, before, fields),
      );
      // Anything but a definitive refusal may have changed the calendar, so it is reread.
      if (outcome.kind !== "rejected") await invalidateMaterial(queryClient).catch(() => {});
      present(outcome, id);
      return outcome;
    } finally {
      busy.current = false;
      setPending(false);
    }
  }

  function present(outcome: CalendarOccurrenceUpdateOutcome, id: string | number) {
    const notice = calendarOccurrenceUpdateNotice(outcome, {
      sentence: true,
      rejection: (error) => ({
        title: classifyMutationError(error, { action: "save this event", form: true }).message,
      }),
    });
    const current = outcome.kind === "conflict" ? outcome.current : null;
    toast[notice.tone](notice.title, {
      id,
      ...(notice.persistent ? persistent : {}),
      ...(notice.description ? { description: notice.description } : {}),
      ...(notice.action && current
        ? { action: { label: notice.action.label, onClick: () => reload(current) } }
        : {}),
    });
  }

  return { save, pending };
}
