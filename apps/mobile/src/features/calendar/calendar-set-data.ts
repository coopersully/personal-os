import type { Calendar } from "@personal-os/domain";
import { useQueryClient } from "@tanstack/react-query";
import { useEffect, useRef, useState } from "react";
import { actionToast, dismissToast } from "../../components/action-toast";
import { holdReadFeedback } from "../../components/read-feedback-scope";
import { useCalendarScope } from "./data";

/**
 * The server applies one versioned set, so a selection lands whole or not at all. Saving is silent;
 * only a selection that could not be confirmed is reported.
 */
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
  const retireDisplay = async () => {
    const display = {
      predicate: (query: { queryKey: readonly unknown[] }) =>
        query.queryKey[0] === "calendar" &&
        query.queryKey[1] === owner &&
        query.queryKey[2] === epoch &&
        (query.queryKey[3] === "events" || query.queryKey[3] === "today"),
    };
    await cache.cancelQueries(display);
    if (!active.current || currentScope.current !== scope) return;
    // Reset display authority. Selection-keyed observers refuse superseded placeholders. Details
    // and editor drafts use singular event keys and remain intact. Occupancy is separate.
    for (const query of cache
      .getQueryCache()
      .findAll({ queryKey: ["calendar", owner, epoch, "events"] }))
      query.reset();
    for (const query of cache
      .getQueryCache()
      .findAll({ queryKey: ["calendar", owner, epoch, "today"] }))
      query.reset();
  };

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
        await retireDisplay();
        if (!current()) {
          dismissToast(id);
          return null;
        }
        cache.setQueryData<Calendar[]>(key, calendars);
        void cache.invalidateQueries({ queryKey: ["calendar", owner, epoch] }).catch(() => {});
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
      const key = ["settings", owner, epoch, "calendar-sources"];
      const release = holdReadFeedback(
        cache.getQueryCache().findAll({ queryKey: key, exact: true }),
      );
      try {
        const calendars = await api.applyCalendarSelection({
          expected: expected.map(({ id, isSelected }) => ({ id, isSelected })),
          selectedIds,
        });
        if (!current()) return false;
        await cache.cancelQueries({ queryKey: key, exact: true });
        if (!current()) return false;
        await retireDisplay();
        if (!current()) return false;
        cache.setQueryData<Calendar[]>(key, calendars);
        void cache.invalidateQueries({ queryKey: ["calendar", owner, epoch] }).catch(() => {});
        if (!current()) return false;
        return true;
      } catch {
        if (!current()) return false;
        await retireDisplay();
        if (!current()) return false;
        try {
          const latest = await api.listCalendars();
          if (current()) {
            await cache.cancelQueries({ queryKey: key, exact: true });
            if (current()) {
              await retireDisplay();
              if (!current()) return false;
              cache.setQueryData<Calendar[]>(key, latest);
              void cache
                .invalidateQueries({ queryKey: ["calendar", owner, epoch] })
                .catch(() => {});
            }
          }
        } catch {
          // The old source snapshot cannot authorize display after a write with a lost
          // acknowledgement. Keep its inventory for recovery, but expose a retryable error.
          if (current())
            cache
              .getQueryCache()
              .find({ queryKey: key, exact: true })
              ?.setState({
                status: "error",
                error: new Error(
                  "Calendar selection is unconfirmed. Reload calendars before viewing events.",
                ),
                isInvalidated: true,
              });
        }
        if (current())
          actionToast("Couldn’t confirm which calendars are shown.").error(
            "Check the list, then try again.",
          );
        return false;
      } finally {
        release();
        busy.current = false;
        if (current()) setPending(false);
      }
    },
  };
}
