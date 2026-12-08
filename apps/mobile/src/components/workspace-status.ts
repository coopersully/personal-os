import { readFinanceDecisions } from "@personal-os/api-client/decisions";
import { localDateAt, localDayRange } from "@personal-os/domain";
import { useQuery } from "@tanstack/react-query";
import { useAuth } from "../features/auth/context";
import { eventOccursOnDay, formatClock } from "../features/calendar/logic";
import { needsYouDecisionsKey } from "../features/finances/needs-you";

/** Counts read for the switcher stay quiet on failure: a missing line is the only sign. */
const meta = { scopedReadFeedback: true };
const plural = (count: number, one: string, many = `${one}s`) =>
  `${count} ${count === 1 ? one : many}`;

/**
 * One short status line per workspace, for the workspace switcher. Reads run only while the
 * switcher is open and share the cache for a minute, so opening it again is instant.
 */
export function useWorkspaceStatuses(enabled: boolean): Partial<Record<string, string>> {
  const { session, state } = useAuth();
  const api = session.api();
  const owner = state.user?.id;
  const timezone = state.user?.planningTimezone;
  const common = { enabled: enabled && !!owner, staleTime: 60_000, meta };
  const due = useQuery({
    ...common,
    queryKey: ["workspace-status", owner, "due-today"],
    queryFn: () => api.listTaskWorkspace({ view: "today", status: "open", due: "today", limit: 1 }),
  });
  const overdue = useQuery({
    ...common,
    queryKey: ["workspace-status", owner, "overdue"],
    queryFn: () =>
      api.listTaskWorkspace({ view: "today", status: "open", due: "overdue", limit: 1 }),
  });
  const done = useQuery({
    ...common,
    queryKey: ["workspace-status", owner, "done-today"],
    queryFn: () => api.listTaskWorkspace({ view: "today", status: "completed", limit: 1 }),
  });
  const now = new Date();
  const day = timezone ? localDayRange(now, timezone) : null;
  const events = useQuery({
    ...common,
    enabled: common.enabled && !!day,
    queryKey: ["workspace-status", owner, "events", day?.from],
    queryFn: () => {
      if (!day) throw new Error("Timezone missing");
      return api.listEvents(day);
    },
  });
  const mail = useQuery({
    ...common,
    queryKey: ["workspace-status", owner, "mail"],
    queryFn: async () => (await api.getMailSetupContext()).accounts,
  });
  const decisions = useQuery({
    ...common,
    queryKey: needsYouDecisionsKey(owner),
    queryFn: () => readFinanceDecisions(api),
    staleTime: 30_000,
  });
  const approvals = useQuery({
    ...common,
    queryKey: ["finances", owner, "action-reviews"],
    queryFn: () => api.listFinanceActionReviews(200),
    staleTime: 30_000,
  });
  const questions = useQuery({
    ...common,
    queryKey: ["finances", owner, "questions"],
    queryFn: () => api.listFinanceQuestions(50),
    staleTime: 30_000,
  });

  const left =
    events.data && timezone
      ? events.data
          .filter(
            (event) =>
              event.status !== "cancelled" &&
              eventOccursOnDay(event, localDateAt(now, timezone), timezone) &&
              (event.allDay || Date.parse(event.endsAt) > now.getTime()),
          )
          .sort((a, b) => Date.parse(a.startsAt) - Date.parse(b.startsAt))
      : undefined;
  const timed = left?.filter((event) => !event.allDay);
  const next = timed?.find((event) => Date.parse(event.startsAt) > now.getTime());
  const unread = mail.data
    ?.flatMap((account) => account.mailboxes)
    .filter((mailbox) => mailbox.role === "inbox")
    .reduce((total, mailbox) => total + mailbox.unreadCount, 0);
  const waiting =
    decisions.data && approvals.data && questions.data
      ? decisions.data.length +
        questions.data.length +
        approvals.data.filter((review) => review.status === "pending").length
      : undefined;
  const late = overdue.data?.total ?? 0;

  const join = (...parts: (string | null | undefined | false)[]) =>
    parts.filter(Boolean).join(" · ") || undefined;
  return {
    index:
      due.data && left
        ? join(
            late > 0 && `${late} overdue`,
            `${due.data.total} due`,
            !late && `${plural(left.length, "event")} left`,
          )
        : undefined,
    tasks:
      due.data && done.data
        ? join(
            late > 0 ? `${late} overdue` : `${due.data.total} due today`,
            `${done.data.total} done`,
          )
        : undefined,
    mail: unread === undefined ? undefined : unread ? `${unread} unread` : "Inbox read",
    calendar: !left
      ? undefined
      : next && timezone
        ? join(`Next ${formatClock(next.startsAt, timezone)}`, `${left.length} left`)
        : left.length
          ? `${plural(left.length, "event")} left`
          : "Nothing else today",
    finances:
      waiting === undefined ? undefined : waiting ? `${waiting} need you` : "Nothing needs you",
  };
}
