import { applyScheduleDecision, undoScheduleDecision } from "@personal-os/api-client/decisions";
import {
  WEEK_PLAN_CARD_LIMIT,
  type WeekPlan,
  type WeekPlanCard,
  type WeekPlanLeftOut,
} from "@personal-os/domain";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { router, Stack } from "expo-router";
import { useRef, useState } from "react";
import { Linking, Text, View } from "react-native";
import { actionToast, confirmWithUndo } from "../../components/action-toast";
import { FilterChip } from "../../components/filter-chip";
import { Action, Section, SectionNote, ToggleRow } from "../../components/forms/form-rows";
import { MoreOptions } from "../../components/forms/more-options";
import { picturePalette } from "../../components/picture-palette";
import { hasPictures, PictureScreen } from "../../components/picture-screen";
import { Placeholder } from "../../components/placeholder";
import type { RowAction } from "../../components/row-action-button";
import { Screen } from "../../components/screen";
import { WorkspaceChrome } from "../../components/workspace-chrome";
import { leaveTo } from "../../navigation/leave-to";
import { spacing, useTheme, withAlpha, workspaceColor } from "../../theme";
import { useAuth } from "../auth/context";
import { WhenPicture } from "../decisions/decision-pictures";
import {
  type DecisionResult,
  type DecisionSide,
  DecisionStack,
  type StackDecision,
} from "../decisions/decision-stack";
import { undoOutcome } from "../decisions/undo-outcome";
import { managerDraft } from "../manager/conversation-draft";
import { progressOverviewAction } from "../progress/data";
import { errorMessage } from "./data";
import { PageRow, Patch, RowGroup } from "./page-parts";
import { weekLoad, weekRange, weekTitle, weekWords } from "./week-load";
import { WeekTowers, weekPictureHeight } from "./week-picture";

const screenTitle = hasPictures ? "Your week" : "Plan your week";
const lengths = [15, 30, 60, 90, 120];
const lengthLabel = (minutes: number) => (minutes < 60 ? `${minutes} min` : `${minutes / 60} hr`);

/** "Tue 9:00 AM – 10:00 AM", in the plan's own time zone. */
export function plannedTime({ startsAt, endsAt }: WeekPlanCard, timeZone: string) {
  const format = (value: string, options: Intl.DateTimeFormatOptions) =>
    new Intl.DateTimeFormat(undefined, { ...options, timeZone }).format(new Date(value));
  const time = { hour: "numeric", minute: "2-digit" } as const;
  return `${format(startsAt, { weekday: "short" })} ${format(startsAt, time)} – ${format(endsAt, time)}`;
}

function weekLabel(weekOf: string) {
  return new Intl.DateTimeFormat(undefined, {
    month: "long",
    day: "numeric",
    timeZone: "UTC",
  }).format(new Date(`${weekOf}T00:00:00Z`));
}

const leftOutReason: Record<WeekPlanLeftOut["why"], string> = {
  needs_estimate: "needs a length",
  week_full: "the week is full enough",
  no_opening: "no opening before it’s due",
  calendar_unavailable: "waiting for your calendar",
};

/** "Tuesday at 9:00 AM", in the plan's own time zone. */
export function offeredTime({ startsAt }: Pick<WeekPlanCard, "startsAt">, timeZone: string) {
  const format = (options: Intl.DateTimeFormatOptions) =>
    new Intl.DateTimeFormat(undefined, { ...options, timeZone }).format(new Date(startsAt));
  return `${format({ weekday: "long" })} at ${format({ hour: "numeric", minute: "2-digit" })}`;
}

const spanLabel = ({ startsAt, endsAt }: WeekPlanCard) => {
  const minutes = Math.round((Date.parse(endsAt) - Date.parse(startsAt)) / 60_000);
  const rest = minutes % 60;
  return minutes < 60
    ? `${minutes} min`
    : `${Math.floor(minutes / 60)} hr${rest ? ` ${rest} min` : ""}`;
};

const talkPrompt =
  "Help me plan my week in nohmi. Read my week plan and my calendar, then go through what needs time one task at a time. Only schedule what I say yes to.";
const talkItThrough = () =>
  void Linking.openURL(`https://claude.ai/new?q=${encodeURIComponent(talkPrompt)}`).catch(() =>
    actionToast("Couldn’t open Claude.").error(),
  );

/**
 * The Sunday plan by hand: ask how long a task takes when nobody has said, offer times on the
 * shared decision stack, and leave the rest alone. The same cards appear on Today, so an answer in
 * either place settles both.
 */
export function WeekPlanScreen() {
  const t = useTheme();
  const { session, state } = useAuth();
  const api = session.api();
  const client = useQueryClient();
  const owner = state.user?.id;
  const key = ["tasks", "week-plan", owner];
  const scope = useRef(owner);
  scope.current = owner;
  const plan = useQuery({ queryKey: key, queryFn: () => api.getWeekPlan(), enabled: !!owner });
  const agent = useQuery({
    queryKey: ["coordinator", owner, "hosts"],
    queryFn: () => api.getCoordinatorHostSetup(),
    enabled: !!owner,
  });
  const [busy, setBusy] = useState(false);
  const events = useQuery({
    queryKey: ["tasks", "week-events", owner, plan.data?.weekOf, plan.data?.timezone],
    queryFn: () => api.listEvents(weekRange(plan.data as WeekPlan)),
    enabled: hasPictures && !!owner && !!plan.data?.calendarReady,
  });
  const connected = agent.data?.schedules.some((s) => s.state === "active") ?? false;
  const data = plan.data;

  /** An answer moves a task, so its lists, Calendar and Today all read again. */
  const settle = () =>
    Promise.all(
      [["tasks"], ["today"], ["decisions", owner], ["calendar", owner]].map((queryKey) =>
        client.invalidateQueries({ queryKey }),
      ),
    );
  /** One toast from start to confirmed result, for every action that isn't an answer. */
  async function run(
    pending: string,
    done: (saved: WeekPlan | undefined) => string,
    work: () => Promise<WeekPlan | undefined>,
    undo?: (saved: WeekPlan | undefined) => Promise<unknown>,
  ) {
    if (busy) return;
    const started = owner;
    setBusy(true);
    const id = actionToast(pending).loading();
    try {
      const saved = await work();
      if (saved && scope.current === started) client.setQueryData(key, saved);
      if (undo)
        confirmWithUndo(
          done(saved),
          { id },
          {
            current: () => scope.current === started,
            revert: async () => {
              try {
                await undo(saved);
                return "undone";
              } catch (error) {
                return undoOutcome(error);
              } finally {
                await settle();
              }
            },
          },
        );
      else actionToast(done(saved)).success({ id });
    } catch (error) {
      actionToast("Couldn’t update your plan").error({ id, description: errorMessage(error) });
    } finally {
      setBusy(false);
      if (scope.current === started) await settle();
    }
  }

  async function decide(
    { card }: { card: WeekPlanCard },
    side: DecisionSide,
  ): Promise<DecisionResult> {
    const started = owner;
    const decision = {
      workspace: "tasks" as const,
      id: card.id,
      revision: card.decisionRevision,
    };
    const outcome = await applyScheduleDecision(
      api,
      decision,
      side === "yes" ? "accept" : "decline",
    );
    if (scope.current !== started) return { outcome: "abandoned" };
    await settle();
    if (outcome !== "applied") return { outcome };
    return {
      outcome,
      title: side === "yes" ? "Added to your week" : "Left out this week",
      undo: async () => {
        if (scope.current !== started) return "refused";
        const undone = await undoScheduleDecision(api, decision);
        await settle();
        return undone;
      },
    };
  }

  const back = () => leaveTo("/tasks");
  if (!data) {
    const waiting = (
      <Screen refreshScope={["tasks", "coordinator"]}>
        {!hasPictures && <Stack.Screen options={{ title: screenTitle }} />}
        <Section>
          {plan.isError ? (
            <Action label="Try again" onPress={() => void plan.refetch()} />
          ) : (
            <Placeholder label="Loading your plan" />
          )}
        </Section>
      </Screen>
    );
    if (!hasPictures) return waiting;
    return (
      <WorkspaceChrome detail={{ title: screenTitle, onBack: back }}>{waiting}</WorkspaceChrome>
    );
  }

  const { weekOf, revision, timezone } = data;
  const decisions = data.cards
    .filter((card) => card.status === "pending")
    .map((card): StackDecision & { card: WeekPlanCard } => ({
      key: `${card.id}:${card.decisionRevision}`,
      workspace: "tasks",
      ...(hasPictures
        ? {
            question: `${card.title} on ${offeredTime(card, timezone)}?`,
            reason: `${card.reason} Takes ${spanLabel(card)}.`,
            helper: "with Calendar",
            detail: `${offeredTime(card, timezone)}, ${spanLabel(card)}`,
            picture: (
              <WhenPicture
                at={card.startsAt}
                endsAt={card.endsAt}
                timeZone={timezone}
                workspace="tasks"
                title={card.title}
              />
            ),
            onAsk: () => {
              const draft = managerDraft.forOwner(owner, session.epoch());
              if (!draft.read().text)
                draft.change(`About ${card.title} on ${offeredTime(card, timezone)}: `, null, []);
              router.push("/agent-chat");
            },
          }
        : {
            question: `Do “${card.title}” ${plannedTime(card, timezone)}?`,
            reason: card.reason,
          }),
      yesLabel: "Add to my week",
      noLabel: "Not this week",
      card,
    }));
  const planned = data.cards.filter((card) => card.status === "accepted");
  // One question at a time. Answering it brings up the next.
  const count = data.suggestions.length;
  // Stop asking once the week already has its full set of cards.
  const unknown =
    data.cards.length + count < WEEK_PLAN_CARD_LIMIT
      ? data.leftOut.find((task) => task.why === "needs_estimate")
      : undefined;
  const rest = data.leftOut.filter((task) => task.why !== "needs_estimate");
  const skip = () =>
    run(
      "Skipping this week…",
      () => "Week skipped",
      () => api.skipWeekPlan({ weekOf, expectedRevision: revision, skipped: true }),
      (saved) =>
        api.skipWeekPlan({
          weekOf,
          expectedRevision: saved?.revision ?? revision + 1,
          skipped: false,
        }),
    );
  const resume = () =>
    run(
      "Bringing this week back…",
      () => "This week is back",
      () => api.skipWeekPlan({ weekOf, expectedRevision: revision, skipped: false }),
    );
  const suggest = () =>
    run(
      "Finding times…",
      (saved) => {
        const waiting = saved?.cards.filter((card) => card.status === "pending").length ?? 0;
        return `${waiting} ${waiting === 1 ? "time" : "times"} to look at`;
      },
      () => api.prepareWeekPlan({ weekOf, expectedRevision: revision }),
    );
  const setAutomatic = (automatic: boolean) =>
    run(
      "Saving…",
      () => (automatic ? "Sunday plan on" : "Sunday plan off"),
      () => api.setWeekPlanAutomatic(automatic),
    );
  const lengthQuestion = unknown && !data.skipped && (
    <Section title="How long will this take?">
      <SectionNote>{unknown.title}</SectionNote>
      <View
        style={{
          flexDirection: "row",
          flexWrap: "wrap",
          gap: spacing.sm,
          padding: spacing.md,
        }}
      >
        {lengths.map((minutes) => (
          <FilterChip
            key={minutes}
            label={lengthLabel(minutes)}
            selected={false}
            color={workspaceColor(t, "tasks")}
            disabled={busy}
            onPress={() =>
              void run(
                "Saving…",
                () => `${unknown.title} takes ${lengthLabel(minutes)}`,
                async () => {
                  await api.updateTask(unknown.taskId, {
                    expectedRevision: unknown.taskRevision,
                    estimateMinutes: minutes,
                  });
                  return undefined;
                },
              )
            }
          />
        ))}
      </View>
    </Section>
  );
  const settled = !data.skipped && (
    <>
      {planned.length > 0 && (
        <Section title="Planned">
          {planned.map((card) => (
            <SectionNote key={card.id}>
              {card.title} · {plannedTime(card, timezone)}
            </SectionNote>
          ))}
        </Section>
      )}
      {data.calendarReady && rest.length > 0 && (
        <Section title="Left for later">
          {rest.map((task) => (
            <SectionNote key={task.taskId}>
              {task.title} · {leftOutReason[task.why]}
            </SectionNote>
          ))}
        </Section>
      )}
    </>
  );

  if (hasPictures) {
    const days = weekLoad(data, events.data ?? null);
    const today = new Intl.DateTimeFormat("en-CA", { timeZone: timezone }).format(new Date());
    const offers = decisions.length + count;
    // A calendar that didn't load must not look like an empty week.
    const unread = data.calendarReady && !events.data;
    const menu: RowAction[] = data.skipped
      ? []
      : [
          ...(count > 0 && data.calendarReady && decisions.length > 0
            ? [
                {
                  id: "suggest",
                  label: "Suggest more",
                  icon: "add" as const,
                  disabled: busy,
                  onPress: () => void suggest(),
                },
              ]
            : []),
          {
            id: "skip",
            label: "Skip this week",
            icon: "calendar",
            disabled: busy,
            onPress: () => void skip(),
          },
          {
            id: "ask",
            label: "Ask nohmi",
            icon: "comment",
            onPress: () => router.push("/agent-chat"),
          },
          progressOverviewAction,
          ...(connected
            ? [
                {
                  id: "automatic",
                  label: data.automatic ? "Stop preparing on Sundays" : "Prepare on Sundays",
                  icon: "agent" as const,
                  disabled: busy,
                  onPress: () => void setAutomatic(!data.automatic),
                },
              ]
            : []),
        ];
    const answered = data.cards.length - decisions.length;
    return (
      <WorkspaceChrome detail={{ title: screenTitle, menu, onBack: back }}>
        <PictureScreen
          tabBar={false}
          refreshScope={["tasks", "coordinator"]}
          picture={{
            palette: picturePalette.tasks,
            title: weekTitle(data, today),
            detail: data.skipped
              ? "nohmi won’t suggest any times."
              : !data.calendarReady
                ? "nohmi can’t tell when you’re free until it updates."
                : unread
                  ? events.isError
                    ? "Your booked time didn’t load. Pull down to try again."
                    : "Reading your calendar…"
                  : offers
                    ? "White is booked. Yellow is what I’d add."
                    : days.some((day) => day.booked)
                      ? "White is booked."
                      : "Nothing is booked yet.",
            art: (height) => (
              <WeekTowers key={unread ? "reading" : "week"} days={days} height={height} />
            ),
            artHeight: weekPictureHeight,
            artLabel: unread || !data.calendarReady ? undefined : weekWords(days),
          }}
        >
          {decisions.length > 0 && !data.skipped && (
            <DecisionStack
              decisions={decisions}
              decide={decide}
              count={data.cards.length > 1 ? `${answered + 1} of ${data.cards.length}` : null}
            />
          )}
          {!decisions.length && lengthQuestion}
          <RowGroup>
            {data.skipped && (
              <PageRow
                key="resume"
                title="Plan this week"
                leading={<Patch icon="calendar" color={t.tasks} />}
                disabled={busy}
                onPress={() => void resume()}
              />
            )}
            {!data.skipped && data.calendarReady && !decisions.length && count > 0 && (
              <PageRow
                key="suggest"
                title={data.cards.length ? "Suggest more" : "Plan my week"}
                detail="One yes or no at a time"
                leading={<Patch icon="tasks" color={t.tasks} />}
                disabled={busy}
                onPress={() => void suggest()}
              />
            )}
            <PageRow
              key="talk"
              title="Talk it through"
              detail="Continue with Claude"
              leading={<Patch icon="memory" color={t.dark ? withAlpha(t.white, 0.16) : t.ink} />}
              onPress={talkItThrough}
            />
          </RowGroup>
          {!data.skipped && (planned.length > 0 || (data.calendarReady && rest.length > 0)) && (
            <MoreOptions>{settled}</MoreOptions>
          )}
        </PictureScreen>
      </WorkspaceChrome>
    );
  }
  return (
    <Screen refreshScope={["tasks", "coordinator"]}>
      <Stack.Screen options={{ title: "Plan your week" }} />
      <Text
        accessibilityRole="header"
        style={{ color: t.ink, fontSize: 22, fontWeight: "600", marginBottom: spacing.lg }}
      >
        Week of {weekLabel(weekOf)}
      </Text>
      {data.skipped ? (
        <Section>
          <SectionNote>You skipped this week. nohmi won’t suggest any times.</SectionNote>
          <Action label="Plan this week" disabled={busy} onPress={() => void resume()} />
        </Section>
      ) : (
        <>
          {decisions.length > 0 && (
            <View style={{ marginBottom: spacing.xl }}>
              <DecisionStack decisions={decisions} decide={decide} />
            </View>
          )}
          {lengthQuestion}
          <Section>
            {!data.calendarReady ? (
              <SectionNote>
                A calendar hasn’t updated lately, so nohmi can’t tell when you’re free. Refresh
                Calendar, then come back.
              </SectionNote>
            ) : count > 0 ? (
              <>
                <SectionNote>
                  {`There’s room for ${count} ${data.cards.length ? "more " : ""}${count === 1 ? "task" : "tasks"}. nohmi asks about each one and adds only what you say yes to.`}
                </SectionNote>
                <Action
                  label={data.cards.length ? "Suggest more" : "Plan my week"}
                  disabled={busy}
                  onPress={() => void suggest()}
                />
              </>
            ) : (
              !decisions.length && (
                <SectionNote>
                  {planned.length ? "Your week is planned." : "Nothing needs a time this week."}
                </SectionNote>
              )
            )}
            {!planned.length && (
              <Action label="Skip this week" disabled={busy} onPress={() => void skip()} />
            )}
          </Section>
          {settled}
        </>
      )}
      {connected && (
        <Section>
          <ToggleRow
            label="Prepare on Sundays"
            detail="nohmi has your plan ready on Today. You still answer each one."
            value={data.automatic}
            disabled={busy}
            onChange={(automatic) => void setAutomatic(automatic)}
          />
        </Section>
      )}
    </Screen>
  );
}
