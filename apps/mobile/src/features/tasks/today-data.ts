import {
  localDateAt,
  localDateToIso,
  localDayRange,
  type TaskWorkspaceItem,
} from "@personal-os/domain";
import { useQuery } from "@tanstack/react-query";
import { useShownInterval } from "../../navigation/shown";
import { useAuth } from "../auth/context";
import { allPages, uniqueItems, useTaskApi } from "./data";
import { finishedToday } from "./picture-logic";
import { type LocalDay, splitToday } from "./today-items";

/** History opens with the newest, so a day is a few pages at most. */
const maxPages = 5;

/** The person's planning day. */
export function useLocalDay(): LocalDay {
  const timeZone = useAuth().state.user?.planningTimezone ?? "UTC";
  const { from, to } = localDayRange(new Date(), timeZone);
  return { from, to, date: localDateToIso(localDateAt(new Date(), timeZone)), timeZone };
}

/** Everything planned or due by the end of today, split into today's own items and older ones. */
export function useTodayItems() {
  const api = useTaskApi();
  const day = useLocalDay();
  const query = useQuery({
    queryKey: ["tasks", "today-items", day.date],
    refetchInterval: useShownInterval(60_000),
    queryFn: async () =>
      uniqueItems(
        await allPages<TaskWorkspaceItem>((cursor) =>
          api.listTaskWorkspace({
            view: "today",
            sort: "auto",
            status: "open",
            limit: 100,
            cursor,
          }),
        ),
      ),
  });
  return { query, day, ...splitToday(query.data ?? [], day) };
}

/**
 * How many of today's items are finished, read from History. Null when it could not be read, and
 * undefined while it loads. The page says so itself, so a failure raises no toast.
 */
export function useDoneToday(enabled: boolean): number | null | undefined {
  const api = useTaskApi();
  const { user } = useAuth().state;
  const timeZone = user?.planningTimezone ?? "UTC";
  const { from, to } = localDayRange(new Date(), timeZone);
  const date = localDateToIso(localDateAt(new Date(), timeZone));
  const done = useQuery({
    queryKey: ["tasks", "done-today", from, to],
    enabled,
    meta: { scopedReadFeedback: true },
    queryFn: async () => {
      let count = 0;
      let cursor: string | undefined;
      for (let page = 0; page < maxPages; page++) {
        const result = await api.listTaskWorkspace({ view: "history", limit: 100, cursor });
        count += result.items.filter((item) =>
          finishedToday(item, { from, to, date }, user?.id),
        ).length;
        const last = result.items.at(-1);
        if (
          !result.nextCursor ||
          (last?.relevantAt && Date.parse(last.relevantAt) < Date.parse(from))
        )
          return count;
        cursor = result.nextCursor;
      }
      throw new Error("Too many finished items to count.");
    },
  });
  return done.isError ? null : done.data;
}
