import type { Calendar } from "@personal-os/domain";
import { useQueryClient } from "@tanstack/react-query";
import { useEffect, useRef, useState } from "react";
import { actionToast, dismissToast } from "../../components/action-toast";
import { holdReadFeedback } from "../../components/read-feedback-scope";
import { useCalendarScope } from "./data";

export function calendarSelectionRevision(calendars: readonly Calendar[]) {
  return JSON.stringify(
    calendars
      .map(({ id, isSelected }) => ({ id, isSelected }))
      .sort((a, b) => a.id.localeCompare(b.id)),
  );
}
/** The server applies one versioned set; there is no optimistic toggle or partial selection. */
export function useCalendarSetApply() {
  const { api, owner, epoch } = useCalendarScope();
  const cache = useQueryClient();
  const scope = `${owner}/${epoch}`;
  const currentScope = useRef(scope);
  currentScope.current = scope;
  const busy = useRef(false);
  const active = useRef(true);
  useEffect(() => {
    active.current = true;
    return () => {
      active.current = false;
    };
  }, []);
  const [pending, setPending] = useState(false);
  return {
    pending,
    isPending: () => busy.current,
    async reload() {
      if (busy.current || !owner) return null;
      const current = () => active.current && currentScope.current === scope;
      busy.current = true;
      setPending(true);
      const id = actionToast("Reloading calendars…").loading();
      const key = ["settings", owner, epoch, "calendar-sources"];
      const release = holdReadFeedback(
        cache.getQueryCache().findAll({ queryKey: key, exact: true }),
      );
      try {
        const calendars = await api.listCalendars();
        await cache.cancelQueries({ queryKey: key, exact: true });
        if (!current()) {
          dismissToast(id);
          return null;
        }
        cache.setQueryData<Calendar[]>(key, calendars);
        await cache.invalidateQueries({ queryKey: ["calendar", owner, epoch] });
        if (!current()) {
          dismissToast(id);
          return null;
        }
        actionToast("Calendars reloaded").success({ id });
        return calendars;
      } catch {
        if (current()) actionToast("Couldn’t reload calendars.").error({ id });
        else dismissToast(id);
        return null;
      } finally {
        release();
        busy.current = false;
        if (current()) setPending(false);
      }
    },
    async apply(expected: readonly Calendar[], selectedIds: string[]) {
      if (busy.current || !owner) return false;
      const current = () => active.current && currentScope.current === scope;
      busy.current = true;
      setPending(true);
      const id = actionToast("Applying calendars…").loading();
      const key = ["settings", owner, epoch, "calendar-sources"];
      const release = holdReadFeedback(
        cache.getQueryCache().findAll({ queryKey: key, exact: true }),
      );
      try {
        const calendars = await api.applyCalendarSelection({
          expected: expected.map(({ id, isSelected }) => ({ id, isSelected })),
          selectedIds,
        });
        if (!current()) {
          dismissToast(id);
          return false;
        }
        await cache.cancelQueries({ queryKey: key, exact: true });
        if (!current()) {
          dismissToast(id);
          return false;
        }
        cache.setQueryData<Calendar[]>(key, calendars);
        await cache.invalidateQueries({ queryKey: ["calendar", owner, epoch] });
        if (!current()) {
          dismissToast(id);
          return false;
        }
        actionToast("Calendars applied").success({ id });
        return true;
      } catch {
        if (!current()) {
          dismissToast(id);
          return false;
        }
        try {
          const latest = await api.listCalendars();
          if (current()) {
            await cache.cancelQueries({ queryKey: key, exact: true });
            if (current()) {
              cache.setQueryData<Calendar[]>(key, latest);
              await cache.invalidateQueries({ queryKey: ["calendar", owner, epoch] });
            }
          }
        } catch {
          /* An uncertain write is not retried. Reload remains the recovery action. */
        }
        if (current())
          actionToast("Couldn’t confirm calendar selection.").error({
            id,
            description:
              "Your preview is still here. Reload to check what was applied before trying again.",
          });
        else dismissToast(id);
        return false;
      } finally {
        release();
        busy.current = false;
        if (current()) setPending(false);
      }
    },
  };
}
