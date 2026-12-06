import { ApiClientError } from "@personal-os/api-client";
import type { TaskWorkspaceItem } from "@personal-os/domain";
import {
  localDateAt,
  localDateTimeToUtc,
  localDayRange,
  type MailThreadSummary,
  mailThreadSummarySchema,
  type TodayCard,
  type TodayPreference,
} from "@personal-os/domain";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useFocusEffect } from "expo-router";
import { useCallback, useEffect, useRef, useState } from "react";
import { AppState } from "react-native";
import { toast } from "sonner-native";
import { useAuth } from "../auth/context";
import { upcomingScope } from "../finances/presentation";
import { spendingRange } from "../finances/spending-math";
import { actOnItem, useTaskAction } from "../tasks/data";
import { useTaskCompletion } from "../tasks/task-completion";

export function useTodayData() {
  const { session, state } = useAuth();
  const api = session.api();
  const owner = state.user?.id;
  const timezone = state.user?.planningTimezone;
  const [now, setNow] = useState(() => new Date());
  useEffect(() => {
    const timer = setInterval(() => setNow(new Date()), 60_000);
    return () => clearInterval(timer);
  }, []);
  const range = timezone ? upcomingScope(timezone, now) : null;
  const start = timezone
    ? localDateTimeToUtc(localDateAt(now, timezone), 0, timezone).toISOString()
    : undefined;
  const day = timezone ? localDayRange(now, timezone) : null;
  const common = {
    enabled: !!owner && !!timezone,
    staleTime: 30_000,
    refetchInterval: 60_000,
    meta: { scopedReadFeedback: true },
  };
  const client = useQueryClient();
  const boardKey = ["today", owner, "dashboard", range?.from] as const;
  const brief = useQuery({
    ...common,
    queryKey: ["today", owner, "brief", range?.from],
    queryFn: () => api.getDailyBrief(),
  });
  const board = useQuery({ ...common, queryKey: boardKey, queryFn: () => api.getTodayDashboard() });
  const goals = useQuery({
    ...common,
    queryKey: ["today", owner, "goals"],
    queryFn: () => api.listGoals(),
  });
  const [savingCard, setSavingCard] = useState(false);
  const savePreference = async (
    change:
      | { card: TodayCard; action: TodayPreference["action"]; slot?: number }
      | { morningHour: number }
      | { weeklyReviewEnabled: boolean },
  ) => {
    if (!board.data || savingCard) return;
    setSavingCard(true);
    const toastId = toast.loading("Saving dashboard preference…");
    try {
      const version = { date: board.data.date, revision: board.data.revision };
      const result =
        "morningHour" in change
          ? await api.updateMorningTime({ ...version, ...change })
          : await api.updateTodayPreference({ ...version, ...change });
      client.setQueryData(boardKey, result);
      toast.success("Dashboard preference saved", { id: toastId });
    } catch {
      await client.invalidateQueries({ queryKey: boardKey });
      toast.error("Couldn’t save this preference. Check the latest layout and try again.", {
        id: toastId,
      });
    } finally {
      setSavingCard(false);
    }
  };
  const saveCard = (card: TodayCard, action: TodayPreference["action"], slot?: number) =>
    savePreference({ card, action, ...(slot !== undefined ? { slot } : {}) });
  const saveMorningHour = (morningHour: number) => savePreference({ morningHour });
  const tasks = useQuery({
    ...common,
    queryKey: ["today", owner, "tasks", range?.from],
    queryFn: () =>
      api.listTaskWorkspace({ view: "today", status: "open", sort: "auto", limit: 100 }),
  });
  const overdue = useQuery({
    ...common,
    queryKey: ["today", owner, "overdue", range?.from],
    queryFn: () =>
      api.listTaskWorkspace({ view: "today", status: "open", due: "overdue", limit: 1 }),
  });
  /**
   * What was checked off today, for the collapsed "done today" list. History reads newest first,
   * so the items completed since local midnight are a prefix of this page.
   */
  const doneToday = useQuery({
    ...common,
    queryKey: ["today", owner, "tasks", "done", range?.from],
    queryFn: async () => {
      const page = await api.listTaskWorkspace({ view: "history", status: "completed", limit: 50 });
      return page.items.filter(
        (item) =>
          !!start &&
          !!item.record.completedAt &&
          Date.parse(item.record.completedAt) >= Date.parse(start),
      );
    },
  });
  const taskAction = useTaskAction();
  const taskCompletion = useTaskCompletion({ origin: { view: "today" } });
  const complete = (item: TaskWorkspaceItem) => {
    // Tasks use the shared completion contract; reminders and read-only rows keep the guarded path.
    if (item.kind === "task" && !item.readOnly) return taskCompletion.complete(item.record);
    return taskAction.run(
      "Completing item…",
      async () => {
        await actOnItem(api, item, "complete");
        await Promise.all([tasks.refetch(), overdue.refetch(), doneToday.refetch()]);
      },
      undefined,
      undefined,
      () => ({ message: "Item completed" }),
    );
  };
  function readSpending(period: "month" | "week") {
    if (!range || !timezone) throw new Error("Timezone missing");
    const scope = {
      ...spendingRange(period, range.from, "monday"),
      through: range.from,
      timezone,
      accountIds: null,
      categoryIds: null,
      basis: "personal_cost" as const,
      includePending: true,
      subtractRefunds: true,
    };
    return api.getFinanceSpending({ scope, grouping: "categories", includeUncategorized: true });
  }
  const month = useQuery({
    ...common,
    queryKey: ["today", owner, "spending", "categories", "month", timezone, range?.from],
    queryFn: () => readSpending("month"),
  });
  const week = useQuery({
    ...common,
    queryKey: ["today", owner, "spending", "categories", "week", timezone, range?.from],
    queryFn: () => readSpending("week"),
  });
  const budgets = useQuery({
    ...common,
    queryKey: ["finances", owner, "budget-status", range?.from.slice(0, 7)],
    queryFn: () => api.getFinanceBudgetStatus(range?.from.slice(0, 7)),
  });
  const upcoming = useQuery({
    ...common,
    queryKey: ["finances", owner, "upcoming", range],
    queryFn: () => {
      if (!range) throw new Error("Timezone missing");
      return api.listFinanceRecurringOccurrences(range);
    },
  });
  const activity = useQuery({
    ...common,
    queryKey: ["today", owner, "agent-activity", start],
    queryFn: () =>
      api.listFinanceActivity({ actor: "agent", type: "financial_action", from: start, limit: 30 }),
  });
  const events = useQuery({
    ...common,
    queryKey: ["today", owner, "events", day?.from],
    queryFn: () => {
      if (!day) throw new Error("Timezone missing");
      return api.listEvents(day);
    },
  });
  const calendars = useQuery({
    ...common,
    queryKey: ["today", owner, "calendars"],
    queryFn: () => api.listCalendars(),
  });
  const mail = useQuery({
    ...common,
    queryKey: ["today", owner, "unread-inbox"],
    queryFn: () => api.listMailThreadSummaries({ mailboxRole: "inbox", unread: true, limit: 20 }),
  });
  const mailAccounts = useQuery({
    ...common,
    queryKey: ["today", owner, "mail-accounts"],
    queryFn: async () => (await api.getMailSetupContext()).accounts,
  });
  const reads = [
    brief,
    board,
    goals,
    tasks,
    doneToday,
    overdue,
    month,
    week,
    budgets,
    upcoming,
    activity,
    events,
    calendars,
    mail,
    mailAccounts,
  ];
  const latest = useRef(reads);
  latest.current = reads;
  const refetch = useCallback(async () => {
    setNow(new Date());
    return Promise.all(latest.current.map((query) => query.refetch()));
  }, []);
  useFocusEffect(
    useCallback(() => {
      if (!owner || !timezone) return;
      void refetch();
      const listener = AppState.addEventListener("change", (status) => {
        if (status === "active") void refetch();
      });
      return () => listener.remove();
    }, [owner, timezone, refetch]),
  );
  const failed = reads.some((query) => query.isError);
  const feedback = useRef<"manual" | "error" | "success" | null>(null);
  const feedbackId = `today-read-${owner}`;
  const feedbackOwner = useRef(owner);
  feedbackOwner.current = owner;
  const feedbackGeneration = useRef(0);
  const refresh = async () => {
    if (feedback.current === "manual") return;
    const generation = feedbackGeneration.current;
    feedback.current = "manual";
    toast.loading("Refreshing Today…", { id: feedbackId });
    const results = await refetch();
    if (feedbackOwner.current !== owner || feedbackGeneration.current !== generation) return;
    if (results.some((result) => result.isError)) {
      feedback.current = "error";
      toast.error("Some of Today couldn’t refresh. Try again when your connection is available.", {
        id: feedbackId,
        action: { label: "Retry", onClick: () => void refreshRef.current() },
      });
    } else {
      feedback.current = "success";
      toast.success("Today refreshed", { id: feedbackId });
    }
  };
  const refreshRef = useRef(refresh);
  refreshRef.current = refresh;
  useEffect(() => {
    if (feedback.current === "manual") return;
    if (failed && feedback.current !== "error") {
      feedback.current = "error";
      toast.error("Some of Today couldn’t refresh.", {
        id: feedbackId,
        action: { label: "Retry", onClick: () => void refreshRef.current() },
      });
    } else if (!failed && feedback.current === "error") {
      feedback.current = null;
      toast.dismiss(feedbackId);
    }
  }, [failed, feedbackId]);
  useEffect(
    () => () => {
      feedbackGeneration.current++;
      feedback.current = null;
      toast.dismiss(feedbackId);
    },
    [feedbackId],
  );
  /**
   * Resolves an attention item's conversation for the reader. Only the body-free summary is
   * kept; the reader loads message text itself and discards it when it closes.
   */
  const readMailThread = async (id: string): Promise<MailThreadSummary | null> => {
    const openId = `today-mail-open-${owner}`;
    toast.loading("Opening conversation…", { id: openId });
    try {
      const thread = mailThreadSummarySchema.parse(await api.getMailThread(id));
      toast.dismiss(openId);
      // A conversation that arrives after the account changed belongs to nobody on screen.
      return feedbackOwner.current === owner ? thread : null;
    } catch (error) {
      if (feedbackOwner.current !== owner) toast.dismiss(openId);
      else if (error instanceof ApiClientError && error.status === 404)
        toast.error("This conversation is no longer available.", { id: openId });
      else
        toast.error("Couldn’t open this conversation. Check your connection and try again.", {
          id: openId,
        });
      return null;
    }
  };
  return {
    brief,
    board,
    goals,
    saveCard,
    saveMorningHour,
    saveWeeklyPreference: (weeklyReviewEnabled: boolean) => savePreference({ weeklyReviewEnabled }),
    savingCard,
    complete,
    completing: taskAction.pending || taskCompletion.pending,
    owner,
    timezone,
    now,
    range,
    start,
    tasks,
    doneToday,
    overdue,
    month,
    week,
    budgets,
    upcoming,
    activity,
    events,
    calendars,
    mail,
    mailAccounts,
    readMailThread,
    failed,
    loading: reads.some((query) => query.isPending),
    refreshing: reads.some((query) => query.isFetching),
    updatedAt: Math.min(...reads.map((query) => query.dataUpdatedAt)),
    refresh,
  };
}
