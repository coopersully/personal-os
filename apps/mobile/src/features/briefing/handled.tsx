import {
  type CalendarAgentEvent,
  isLocalToday,
  type MailRecap,
  mailRecapLine,
  type TasksAgentItem,
  type TodayGlance,
} from "@personal-os/domain";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useEffect, useRef, useState } from "react";
import { Platform } from "react-native";
import { actionToast, dismissToast } from "../../components/action-toast";
import { getItemAsync, setItemAsync } from "../../components/device-storage";
import { useShown } from "../../navigation/shown";
import { useTheme } from "../../theme";
import { useAuth } from "../auth/context";
import { RecapSheet } from "../mail/recap-sheet";
import { openGlancePath } from "./live-data";
import { TodayRow, TodaySection } from "./today-list";

/** Closed tasks and added events shown before the rest is left to their workspaces. */
const ROWS_PER_SOURCE = 3;

const phone = Platform.OS !== "web";

const handledMail = (counts: MailRecap["counts"]) =>
  counts.filed + counts.archived + counts.snoozed + counts.drafted;

/** What the agents did today and the person has not already taken back, newest first. */
export function handledRows(
  events: readonly CalendarAgentEvent[],
  items: readonly TasksAgentItem[],
  now: Date,
  timeZone: string,
) {
  const newest = <T extends { createdAt: string }>(rows: T[]) =>
    rows
      .filter((row) => isLocalToday(row.createdAt, now, timeZone))
      .sort((left, right) => Date.parse(right.createdAt) - Date.parse(left.createdAt));
  const closed = newest(items.filter((item) => item.status === "closed"));
  const added = newest(events.filter((event) => event.status === "added"));
  return {
    closed: closed.slice(0, ROWS_PER_SOURCE),
    added: added.slice(0, ROWS_PER_SOURCE),
    /** All of them, also the ones left to their workspaces. */
    count: closed.length + added.length,
  };
}

const openKey = "personal-os.today.handled-open.v1";
/** Folded until the person opens it, which this device remembers. */
function useHandledFold() {
  const [open, setOpen] = useState(false);
  const touched = useRef(false);
  useEffect(() => {
    let current = true;
    void getItemAsync(openKey)
      .then((saved) => {
        // Someone can fold or open it before the device answers.
        if (current && !touched.current) setOpen(saved === "true");
      })
      .catch(() => {});
    return () => {
      current = false;
    };
  }, []);
  return {
    open,
    toggle: () => {
      touched.current = true;
      setOpen(!open);
      // A device that can't save it starts folded at the next launch.
      void Promise.resolve(setItemAsync(openKey, String(!open))).catch(() => {});
    },
  };
}

/** The reads behind Handled for you, for the page's own refresh. */
export const handledKeys = (owner: string | undefined) => [
  ["mail", owner, "recap"],
  ["calendar", owner, "agent-events"],
  ["tasks-agent", owner, "items"],
];

/**
 * What was handled today, as real rows: Mail's work opens its recap, and each task an agent closed
 * or event it added has its own Undo. It is folded to its title and a count until it is opened. With
 * nothing to list there is no section at all.
 */
export function HandledForYou({ glance }: { glance: TodayGlance }) {
  const t = useTheme();
  const { session, state } = useAuth();
  const api = session.api();
  const owner = state.user?.id;
  const client = useQueryClient();
  const fold = useHandledFold();
  const [recapOpen, setRecapOpen] = useState(false);
  const read = { staleTime: 60_000, meta: { scopedReadFeedback: true } };
  const recap = useQuery({
    ...read,
    queryKey: ["mail", owner, "recap"],
    queryFn: () => api.getMailRecap(),
    enabled: !!owner && glance.handledCount > 0,
  });
  const events = useQuery({
    ...read,
    queryKey: ["calendar", owner, "agent-events"],
    queryFn: () => api.listCalendarAgentEvents(),
    enabled: !!owner && glance.agentConnected,
  });
  const items = useQuery({
    ...read,
    queryKey: ["tasks-agent", owner, "items"],
    queryFn: () => api.listTasksAgentItems(),
    enabled: !!owner && glance.agentConnected,
  });
  // A failed read is not an empty day: one deduplicated, retryable error says so.
  const failed = [recap, events, items].filter((query) => query.isError);
  const retry = useRef(() => {});
  retry.current = () => {
    for (const query of failed) void query.refetch();
  };
  const trouble = failed.length > 0;
  const feedbackId = `today-handled-${owner}`;
  // Only the page on screen says what failed. Opened again, it says so then.
  const shown = useShown();
  useEffect(() => {
    if (!shown) return;
    if (trouble)
      actionToast("Couldn’t check everything that was handled").problem({
        id: feedbackId,
        action: { label: "Retry", onClick: () => retry.current() },
      });
    else dismissToast(feedbackId);
  }, [trouble, feedbackId, shown]);
  useEffect(() => () => void dismissToast(feedbackId), [feedbackId]);
  // One Undo per row at a time.
  const undoing = useRef(new Set<string>());
  const [pending, setPending] = useState<ReadonlySet<string>>(() => new Set());
  async function undo(id: string, done: string, revert: () => Promise<unknown>) {
    if (undoing.current.has(id)) return;
    undoing.current.add(id);
    setPending(new Set(undoing.current));
    const toast = actionToast("Undoing…").loading();
    try {
      await revert();
      actionToast(done).success({ id: toast });
    } catch {
      actionToast("Couldn’t undo").error({
        id: toast,
        description: "It may have changed. Refresh and try again.",
      });
    } finally {
      undoing.current.delete(id);
      setPending(new Set(undoing.current));
      void Promise.all(
        [["tasks-agent", owner], ["calendar", owner], ["today", owner], ["tasks"]].map((queryKey) =>
          client.invalidateQueries({ queryKey }),
        ),
      );
    }
  }
  const counts = recap.data?.counts;
  const mail = counts ? handledMail(counts) : 0;
  const { closed, added, count } = handledRows(
    events.data?.events ?? [],
    items.data?.items ?? [],
    new Date(),
    glance.timeZone,
  );
  if (!mail && !closed.length && !added.length) return null;
  const mailRow = counts && mail > 0 && (
    <TodayRow
      icon="mail"
      color={t.mail}
      title={mail === 1 ? "1 email handled" : `${mail} emails handled`}
      context={mailRecapLine(counts)}
      onPress={() => setRecapOpen(true)}
    />
  );
  return (
    <>
      <TodaySection title="Handled for you" aside={String(mail + count)} fold={fold}>
        {/* On iPhone Mail's many small things lead, as in the design. */}
        {phone && mailRow}
        {closed.map((item) => (
          <TodayRow
            key={item.id}
            icon="tasks"
            color={t.tasks}
            title={`Closed “${item.title}”`}
            context={item.evidence?.summary ?? item.reason}
            onPress={
              item.taskId
                ? () => openGlancePath(`/tasks?task=${encodeURIComponent(item.taskId ?? "")}`)
                : undefined
            }
            action={{
              label: "Undo",
              name: `Undo closing ${item.title}`,
              disabled: pending.has(item.id),
              onPress: () =>
                void undo(item.id, `Reopened ${item.title}`, () => api.undoTasksAgentItem(item.id)),
            }}
          />
        ))}
        {added.map((event) => (
          <TodayRow
            key={event.id}
            icon="calendar"
            color={t.calendar}
            title={`Added “${event.title}”`}
            context={new Intl.DateTimeFormat("en-US", {
              weekday: "short",
              month: "short",
              day: "numeric",
              hour: "numeric",
              minute: "2-digit",
              timeZone: glance.timeZone,
            }).format(new Date(event.startsAt))}
            onPress={
              event.eventId
                ? () => openGlancePath(`/calendar?event=${encodeURIComponent(event.eventId ?? "")}`)
                : undefined
            }
            action={{
              label: "Undo",
              name: `Undo adding ${event.title}`,
              disabled: pending.has(event.id),
              onPress: () =>
                void undo(event.id, `Removed ${event.title}`, () =>
                  api.undoCalendarAgentEvent(event.id),
                ),
            }}
          />
        ))}
        {!phone && mailRow}
      </TodaySection>
      {recapOpen && (
        <RecapSheet
          close={() => setRecapOpen(false)}
          open={(threadId) => {
            setRecapOpen(false);
            openGlancePath(`/mail?thread=${encodeURIComponent(threadId)}`);
          }}
        />
      )}
    </>
  );
}
