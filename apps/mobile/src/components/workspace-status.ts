import type { TodayGlance, TodayGlanceWorkspace } from "@personal-os/domain";
import { useQuery } from "@tanstack/react-query";
import { useAuth } from "../features/auth/context";
import { glanceClock, glanceKey } from "../features/briefing/live-data";
import { useWorkspaceAccess } from "../navigation/access";

export type WorkspaceStatuses = Partial<Record<string, string>>;

/** One short line per workspace. A workspace nohmi could not check says nothing. */
export function workspaceStatuses(glance: TodayGlance): WorkspaceStatuses {
  const listed = new Map(
    [...glance.needsYou, ...(glance.decisions ?? [])].map((item) => [item.id, item.workspace]),
  );
  const count = (workspace: TodayGlanceWorkspace) =>
    [...listed.values()].filter((owner) => owner === workspace).length +
    (glance.more?.find((item) => item.workspace === workspace)?.count ?? 0);
  const line = (workspace: TodayGlanceWorkspace, quiet: string) => {
    const coverage = glance.sources.find((source) => source.workspace === workspace)?.coverage;
    if (coverage === "not_connected") return "Not set up yet";
    if (coverage !== "covered") return undefined;
    const waiting = count(workspace);
    return waiting ? `${waiting} need${waiting === 1 ? "s" : ""} you` : quiet;
  };
  const { kind, count: total } = glance.verdict;
  return Object.fromEntries(
    Object.entries({
      index:
        kind === "needs_you"
          ? `${total} need${total === 1 ? "s" : ""} you`
          : kind === "clear"
            ? "Nothing needs you"
            : undefined,
      tasks: line("tasks", "Nothing due"),
      mail: line("mail", "Nothing needs you"),
      calendar: glance.nextEvent
        ? `Next at ${glanceClock(glance.nextEvent.startsAt, glance.timeZone)}`
        : line("calendar", "Nothing else today"),
      finances: line("finances", glance.money?.text ?? "Nothing needs you"),
    }).filter((entry): entry is [string, string] => !!entry[1]),
  );
}

/** Reads Today's own glance while the switcher is open, so both always agree. */
export function useWorkspaceStatuses(open: boolean): WorkspaceStatuses {
  const { session, state } = useAuth();
  const owner = state.user?.id;
  const { full } = useWorkspaceAccess();
  const { data } = useQuery({
    queryKey: glanceKey(owner),
    queryFn: () => session.api().getTodayGlance(),
    // The glance is Today's, which only a full account has.
    enabled: open && full && !!owner,
    staleTime: 30_000,
    // A missing line is the only sign of a failed read; the switcher works without it.
    meta: { scopedReadFeedback: true },
  });
  return data ? workspaceStatuses(data) : {};
}
