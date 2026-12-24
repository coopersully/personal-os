import { localDateAt, localDateToIso, type TaskWorkspaceItem } from "@personal-os/domain";
import { useQuery } from "@tanstack/react-query";
import { useAuth } from "../auth/context";
import { useTaskApi } from "./data";
import { useLocalDay } from "./today-data";

/** Beyond this many pages a count is "500+", not a longer wait. */
const maxPages = 5;

/** The last day of this week. Weeks start on Monday, as habits do. */
export function weekEnd(date: string) {
  const day = new Date(`${date}T12:00:00Z`);
  day.setUTCDate(day.getUTCDate() + ((7 - day.getUTCDay()) % 7));
  return day.toISOString().slice(0, 10);
}

const localDay = (at: string | null, timeZone: string) =>
  at ? localDateToIso(localDateAt(new Date(at), timeZone)) : null;

/** Pages of one ordered list, read until `past` says the rest can't count. */
async function countWhile(
  load: (cursor?: string) => Promise<{ items: TaskWorkspaceItem[]; nextCursor: string | null }>,
  counts: (item: TaskWorkspaceItem) => boolean,
  past: (item: TaskWorkspaceItem) => boolean,
) {
  let count = 0;
  let cursor: string | undefined;
  for (let page = 0; page < maxPages; page++) {
    const result = await load(cursor);
    count += result.items.filter(counts).length;
    const last = result.items.at(-1);
    if (!result.nextCursor || !last || past(last)) return { count, more: false };
    cursor = result.nextCursor;
  }
  return { count, more: true };
}
const counted = ({ count, more }: { count: number; more: boolean }) => `${count}${more ? "+" : ""}`;

/** The lines on the Browse tiles that need more than one total. Undefined until read. */
export function useBrowseFacts() {
  const owner = useAuth().state.user?.id;
  const api = useTaskApi();
  const day = useLocalDay();
  const quiet = { scopedReadFeedback: true };
  const upcoming = useQuery({
    queryKey: ["tasks", "upcoming-week", day.date],
    meta: quiet,
    queryFn: async () => {
      const end = weekEnd(day.date);
      const thisWeek = (item: TaskWorkspaceItem) =>
        (localDay(item.relevantAt, day.timeZone) ?? "9999") <= end;
      return countWhile(
        (cursor) => api.listTaskWorkspace({ view: "upcoming", sort: "date", limit: 100, cursor }),
        thisWeek,
        (item) => !thisWeek(item),
      );
    },
  });
  const done = useQuery({
    queryKey: ["tasks", "done-month", day.date],
    meta: quiet,
    queryFn: async () => {
      const month = day.date.slice(0, 7);
      const at = (value: string | null) => localDay(value, day.timeZone)?.slice(0, 7) ?? "";
      return countWhile(
        (cursor) => api.listTaskWorkspace({ view: "history", limit: 100, cursor }),
        (item) => at(item.record.completedAt) === month,
        (item) => at(item.relevantAt) < month,
      );
    },
  });
  const rituals = useQuery({
    // The Rituals page's own read, so a ritual turned on there is on here too.
    queryKey: ["personal-rituals", owner, "definitions"],
    meta: quiet,
    queryFn: () => api.listRituals(),
  });
  const tags = useQuery({
    queryKey: ["tasks", "tags"],
    meta: quiet,
    queryFn: async () => {
      const uses = new Map<string, number>();
      let cursor: string | undefined;
      for (let page = 0; page < maxPages; page++) {
        const result = await api.listTaskWorkspace({ kind: "task", limit: 100, cursor });
        for (const item of result.items)
          for (const tag of item.kind === "task" ? item.record.tags : [])
            uses.set(tag, (uses.get(tag) ?? 0) + 1);
        if (!result.nextCursor) break;
        cursor = result.nextCursor;
      }
      // The ones in use most, and a stable order between equals.
      return [...uses]
        .sort(([a, x], [b, y]) => y - x || a.localeCompare(b))
        .slice(0, 12)
        .map(([tag]) => tag);
    },
  });
  return {
    upcoming: upcoming.data && `${counted(upcoming.data)} this week`,
    done: done.data && `${counted(done.data)} this month`,
    rituals: rituals.data && ritualLine(rituals.data.rituals),
    tags: tags.data ?? [],
  };
}

/** "Morning, Evening": the rituals that are on, without the word every one of them ends with. */
export function ritualLine(rituals: readonly { title: string; enabled: boolean }[]) {
  const names = rituals
    .filter((ritual) => ritual.enabled)
    .map(({ title }) => title.replace(/\s+ritual$/i, ""));
  return names.length ? names.join(", ") : "None on";
}
