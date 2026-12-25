import {
  type RitualSourceData,
  type RitualSourceView,
  type RitualStep,
  type RitualStepSource,
  type RitualTemplate,
  ritualSourceReads,
  ritualSourceView,
  ritualStepType,
  type TodayGlance,
} from "@personal-os/domain";
import { useQuery } from "@tanstack/react-query";
import { useState } from "react";
import { ActivityIndicator, Pressable, Text, View } from "react-native";
import { Chevron } from "../../components/chevron";
import { GlassSurface } from "../../components/glass-surface";
import { useAuth } from "../auth/context";
import { awayZone, useRereadInZone } from "../calendar/shown-zone";
import { InboxStack, type InboxWorkspace } from "../decisions/inbox-stack";
import { glanceKey, openGlancePath } from "./live-data";
import type { RitualAnswerOption } from "./ritual-answers";
import type { RitualPalette } from "./ritual-palette";

/**
 * The choices a chart puts in front of the person. Morning keeps to what shapes the day; evening
 * is the review time for choices that lose nothing by waiting, so it adds Finances.
 */
export function chartWorkspaces(template: RitualTemplate | null | undefined): InboxWorkspace[] {
  return template === "morning" ? ["calendar", "tasks"] : ["calendar", "tasks", "finances"];
}

function useGlance(wanted: boolean) {
  const { session, state } = useAuth();
  const owner = state.user?.id;
  const glance = useQuery({
    queryKey: glanceKey(owner),
    queryFn: () => session.api().getTodayGlance(awayZone(state.user?.planningTimezone)),
    enabled: !!owner && wanted,
    staleTime: 30_000,
    meta: { scopedReadFeedback: true },
  });
  useRereadInZone(wanted ? glance.data?.timeZone : undefined, glance.refetch);
  return glance;
}

/** Choices come from agents, so a chart shows none until one is connected. */
export function useChartChoices(wanted: boolean) {
  const glance = useGlance(wanted);
  return wanted && glance.data?.agentConnected === true;
}

/** Today's open tasks and reminders, needs first, each once. */
export function taskPicks(glance: Pick<TodayGlance, "needsYou" | "checklist">) {
  const picks = new Map<string, RitualAnswerOption>();
  for (const item of glance.needsYou)
    if (item.kind === "task" || item.kind === "reminder")
      picks.set(item.title, { id: item.title, title: item.title, detail: item.context });
  for (const item of glance.checklist)
    if (!item.done && !picks.has(item.title))
      picks.set(item.title, { id: item.title, title: item.title });
  return [...picks.values()].slice(0, 5);
}

/** Undefined until Today has answered; empty when there is nothing to pick or it could not be read. */
export function useTaskPicks(wanted: boolean): RitualAnswerOption[] | undefined {
  const glance = useGlance(wanted);
  if (glance.isError && !glance.data) return [];
  return glance.data && taskPicks(glance.data);
}

export type RitualSource = {
  view: RitualSourceView | null;
  failed: boolean;
  /** The workspaces whose choices are answered here, or null when none can be. */
  answers: InboxWorkspace[] | null;
  /** How many of those choices still wait, once known. */
  waiting: number | undefined;
  setWaiting: (count: number) => void;
  open: (path: string, close: () => void) => void;
};

/** What a Show or Decide step reads: its lines, and the choices it can settle in place. */
export function useRitualSource(
  step: RitualStep & { source: RitualStepSource },
  template: RitualTemplate | null | undefined,
): RitualSource {
  const { session, state } = useAuth();
  const owner = state.user?.id;
  const reads = ritualSourceReads(step.source);
  const query = useQuery({
    queryKey: ["today", owner, "ritual-source", reads],
    queryFn: async (): Promise<RitualSourceData> => {
      const api = session.api();
      return reads === "finance"
        ? { finance: await api.getFinanceGlance() }
        : { today: await api.getTodayGlance(awayZone(state.user?.planningTimezone)) };
    },
    enabled: !!owner,
    staleTime: 60_000,
  });
  useRereadInZone(query.data?.today?.timeZone, query.refetch);
  const answers = useChartChoices(ritualStepType(step) === "decide");
  const [waiting, setWaiting] = useState<number>();
  const loaded = query.data ? ritualSourceView(step.source, query.data) : null;
  const choices = new Set(
    [...(query.data?.today?.decisions ?? []), ...(query.data?.today?.needsYou ?? [])]
      .filter((item) => item.action === "yes_no")
      .map((item) => item.id),
  );
  // A choice answered on its card never repeats as a link below it.
  const view =
    answers && loaded
      ? {
          ...loaded,
          items:
            step.source === "finances.open_questions" && waiting
              ? []
              : loaded.items.filter((item) => !choices.has(item.id)),
        }
      : loaded;
  return {
    view,
    failed: query.isError,
    answers: answers
      ? step.source === "today.needs_you"
        ? chartWorkspaces(template)
        : ["finances"]
      : null,
    waiting,
    setWaiting,
    open: (path, close) => {
      // The ritual is a full screen, so it steps aside before the record opens.
      close();
      openGlancePath(path);
    },
  };
}

export function RitualSourceItems({
  palette,
  source: { view, failed, answers, waiting, setWaiting },
  onOpen,
}: {
  palette: RitualPalette;
  source: RitualSource;
  onOpen: (path: string) => void;
}) {
  return (
    <View style={{ gap: 8 }}>
      {answers && <InboxStack onWaiting={setWaiting} workspaces={answers} />}
      {failed ? (
        <Text style={{ color: palette.secondary, fontSize: 17 }}>
          Couldn’t load this right now.
        </Text>
      ) : !view ? (
        <ActivityIndicator accessibilityLabel="Loading" color={palette.ink} />
      ) : view.items.length === 0 ? (
        (!answers || waiting === 0) && (
          <Text style={{ color: palette.secondary, fontSize: 17 }}>{view.empty}</Text>
        )
      ) : (
        view.items.map((item) => (
          <GlassSurface
            onSky
            key={item.id}
            colorScheme={palette.dark ? "dark" : "light"}
            style={{ borderRadius: 24, overflow: "hidden" }}
          >
            <Pressable
              accessibilityRole="link"
              accessibilityLabel={item.detail ? `${item.title}, ${item.detail}` : item.title}
              disabled={!item.path}
              onPress={() => item.path && onOpen(item.path)}
              style={{
                minHeight: 58,
                flexDirection: "row",
                alignItems: "center",
                gap: 12,
                paddingHorizontal: 20,
                paddingVertical: 12,
              }}
            >
              <View style={{ flex: 1 }}>
                <Text
                  numberOfLines={2}
                  style={{ color: palette.ink, fontSize: 18, fontWeight: "600" }}
                >
                  {item.title}
                </Text>
                {item.detail ? (
                  <Text style={{ color: palette.secondary, fontSize: 15 }}>{item.detail}</Text>
                ) : null}
              </View>
              {item.path ? <Chevron color={palette.secondary} /> : null}
            </Pressable>
          </GlassSurface>
        ))
      )}
    </View>
  );
}
