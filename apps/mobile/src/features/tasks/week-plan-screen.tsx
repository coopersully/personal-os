import { applyScheduleDecision, undoScheduleDecision } from "@personal-os/api-client/decisions";
import {
  WEEK_PLAN_CARD_LIMIT,
  type WeekPlan,
  type WeekPlanCard,
  type WeekPlanLeftOut,
} from "@personal-os/domain";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Stack } from "expo-router";
import { useRef, useState } from "react";
import { Text, View } from "react-native";
import { actionToast, confirmWithUndo } from "../../components/action-toast";
import { FilterChip } from "../../components/filter-chip";
import { Action, Section, SectionNote, ToggleRow } from "../../components/forms/form-rows";
import { Placeholder } from "../../components/placeholder";
import { Screen } from "../../components/screen";
import { spacing, useTheme, workspaceColor } from "../../theme";
import { useAuth } from "../auth/context";
import {
  type DecisionResult,
  type DecisionSide,
  DecisionStack,
  type StackDecision,
} from "../decisions/decision-stack";
import { undoOutcome } from "./agent-screen";
import { errorMessage } from "./data";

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

  if (!data)
    return (
      <Screen refreshScope={["tasks", "coordinator"]}>
        <Stack.Screen options={{ title: "Plan your week" }} />
        <Section>
          {plan.isError ? (
            <Action label="Try again" onPress={() => void plan.refetch()} />
          ) : (
            <Placeholder label="Loading your plan" />
          )}
        </Section>
      </Screen>
    );

  const { weekOf, revision, timezone } = data;
  const decisions = data.cards
    .filter((card) => card.status === "pending")
    .map((card): StackDecision & { card: WeekPlanCard } => ({
      key: `${card.id}:${card.decisionRevision}`,
      workspace: "tasks",
      question: `Do “${card.title}” ${plannedTime(card, timezone)}?`,
      reason: card.reason,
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
          <Action
            label="Plan this week"
            disabled={busy}
            onPress={() =>
              void run(
                "Bringing this week back…",
                () => "This week is back",
                () => api.skipWeekPlan({ weekOf, expectedRevision: revision, skipped: false }),
              )
            }
          />
        </Section>
      ) : (
        <>
          {decisions.length > 0 && (
            <View style={{ marginBottom: spacing.xl }}>
              <DecisionStack decisions={decisions} decide={decide} />
            </View>
          )}
          {unknown && (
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
          )}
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
                  onPress={() =>
                    void run(
                      "Finding times…",
                      (saved) => {
                        const waiting =
                          saved?.cards.filter((card) => card.status === "pending").length ?? 0;
                        return `${waiting} ${waiting === 1 ? "time" : "times"} to look at`;
                      },
                      () => api.prepareWeekPlan({ weekOf, expectedRevision: revision }),
                    )
                  }
                />
              </>
            ) : (
              !decisions.length && (
                <SectionNote>
                  {planned.length ? "Your week is planned." : "Nothing needs a time this week."}
                </SectionNote>
              )
            )}
            <Action
              label="Skip this week"
              disabled={busy}
              onPress={() =>
                void run(
                  "Skipping this week…",
                  () => "Week skipped",
                  () => api.skipWeekPlan({ weekOf, expectedRevision: revision, skipped: true }),
                  (saved) =>
                    api.skipWeekPlan({
                      weekOf,
                      expectedRevision: saved?.revision ?? revision + 1,
                      skipped: false,
                    }),
                )
              }
            />
          </Section>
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
      )}
      {connected && (
        <Section>
          <ToggleRow
            label="Prepare on Sundays"
            detail="nohmi has your plan ready on Today. You still answer each one."
            value={data.automatic}
            disabled={busy}
            onChange={(automatic) =>
              void run(
                "Saving…",
                () => (automatic ? "Sunday plan on" : "Sunday plan off"),
                () => api.setWeekPlanAutomatic(automatic),
              )
            }
          />
        </Section>
      )}
    </Screen>
  );
}
