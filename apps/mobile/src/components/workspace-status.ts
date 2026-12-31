import {
  connectionProblemTitle,
  connectionProblemWorkspaceSchema,
  type TodayGlance,
  type TodayGlanceWorkspace,
} from "@personal-os/domain";
import { useQuery } from "@tanstack/react-query";
import { useAuth } from "../features/auth/context";
import { glanceClock, glanceKey } from "../features/briefing/live-data";
import { awayZone, useRereadInZone } from "../features/calendar/shown-zone";
import { useWorkspaceAccess } from "../navigation/access";
import { useConnectionProblems } from "./connection-problems";

export type WorkspaceStatuses = Partial<Record<string, string>>;

/** "in 12 min" within the hour, otherwise "at 3:00". */
function untilEvent(startsAt: string, timeZone: string, now: Date) {
  const minutes = Math.ceil((Date.parse(startsAt) - now.getTime()) / 60_000);
  if (minutes <= 0) return "now";
  return minutes < 60 ? `in ${minutes} min` : `at ${glanceClock(startsAt, timeZone)}`;
}

/** One short line per workspace. A workspace nohmi could not check says nothing. */
export function workspaceStatuses(glance: TodayGlance, now = new Date()): WorkspaceStatuses {
  const listed = [
    ...new Map(
      [...glance.needsYou, ...(glance.decisions ?? [])].map((item) => [item.id, item]),
    ).values(),
  ];
  const line = (workspace: TodayGlanceWorkspace, quiet: string) => {
    const coverage = glance.sources.find((source) => source.workspace === workspace)?.coverage;
    if (coverage === "not_connected") return "Not set up yet";
    if (coverage !== "covered") return undefined;
    const rows = listed.filter((item) => item.workspace === workspace);
    const count =
      rows.length + (glance.more?.find((item) => item.workspace === workspace)?.count ?? 0);
    const person = count === 1 ? rows[0]?.person : undefined;
    if (person) return `${person.split(" ")[0]} needs a reply`;
    // Work that is due is counted as what is left; a question for the person is not work.
    if (count && workspace === "tasks" && rows.every((item) => item.urgency !== "decision"))
      return `${count} left today`;
    return count ? `${count} need${count === 1 ? "s" : ""} you` : quiet;
  };
  const { kind, count: total } = glance.verdict;
  const { money, nextEvent } = glance;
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
      calendar: nextEvent
        ? `${nextEvent.title} ${untilEvent(nextEvent.startsAt, glance.timeZone, now)}`
        : line("calendar", "Nothing else today"),
      finances:
        [money?.verdict, money?.daily].filter(Boolean).join(", ") ||
        line("finances", money?.text ?? "Nothing needs you"),
    }).filter((entry): entry is [string, string] => !!entry[1]),
  );
}

/** Reads Today's own glance while the switcher is open, so both always agree. */
export function useWorkspaceStatuses(open: boolean): WorkspaceStatuses {
  const { session, state } = useAuth();
  const owner = state.user?.id;
  const { full } = useWorkspaceAccess();
  const { data, refetch } = useQuery({
    queryKey: glanceKey(owner),
    queryFn: () => session.api().getTodayGlance(awayZone(state.user?.planningTimezone)),
    // The glance is Today's, which only a full account has.
    enabled: open && full && !!owner,
    staleTime: 30_000,
    // A missing line is the only sign of a failed read; the switcher works without it.
    meta: { scopedReadFeedback: true },
  });
  useRereadInZone(open ? data?.timeZone : undefined, refetch);
  const { problems } = useConnectionProblems(undefined, open);
  // What isn't arriving matters more than what the glance could still count.
  const broken = connectionProblemWorkspaceSchema.options
    .filter((workspace) => problems.some(({ workspaces }) => workspaces.includes(workspace)))
    .map((workspace) => [workspace, connectionProblemTitle(problems, workspace)]);
  return { ...(data ? workspaceStatuses(data) : {}), ...Object.fromEntries(broken) };
}
