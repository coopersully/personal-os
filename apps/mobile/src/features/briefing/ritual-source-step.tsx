import {
  type RitualSourceData,
  type RitualSourceView,
  type RitualStep,
  type RitualStepSource,
  type RitualTemplate,
  ritualSourceReads,
  ritualSourceView,
  ritualStepType,
} from "@personal-os/domain";
import { useQuery } from "@tanstack/react-query";
import { useState } from "react";
import { ActivityIndicator, Pressable, Text, View } from "react-native";
import { Chevron } from "../../components/chevron";
import { useAuth } from "../auth/context";
import { awayZone, useRereadInZone } from "../calendar/shown-zone";
import { InboxStack, type InboxWorkspace } from "../decisions/inbox-stack";
import { glanceKey, openGlancePath } from "./live-data";
import { ritualSheet } from "./ritual-palette";
import { largestWords, useLargeWords } from "./ritual-words";

/**
 * The choices a chart puts in front of the person. Morning keeps to what shapes the day; evening
 * is the review time for choices that lose nothing by waiting, so it adds Finances.
 */
export function chartWorkspaces(template: RitualTemplate | null | undefined): InboxWorkspace[] {
  return template === "morning" ? ["calendar", "tasks"] : ["calendar", "tasks", "finances"];
}

export function useGlance(wanted: boolean) {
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
  source: { view, failed, answers, waiting, setWaiting },
  onOpen,
}: {
  source: RitualSource;
  onOpen: (path: string) => void;
}) {
  const large = useLargeWords();
  return (
    <View style={{ gap: 8 }}>
      {answers && <InboxStack onWaiting={setWaiting} workspaces={answers} />}
      {failed ? (
        <Text
          maxFontSizeMultiplier={largestWords}
          style={{ color: ritualSheet.secondary, fontSize: 17 }}
        >
          Couldn’t load this right now.
        </Text>
      ) : !view ? (
        <ActivityIndicator accessibilityLabel="Loading" color={ritualSheet.ink} />
      ) : view.items.length === 0 ? (
        (!answers || waiting === 0) && (
          <Text
            maxFontSizeMultiplier={largestWords}
            style={{ color: ritualSheet.secondary, fontSize: 17 }}
          >
            {view.empty}
          </Text>
        )
      ) : (
        view.items.map((item) => (
          <Pressable
            key={item.id}
            accessibilityRole="link"
            accessibilityLabel={item.detail ? `${item.title}, ${item.detail}` : item.title}
            disabled={!item.path}
            onPress={() => item.path && onOpen(item.path)}
            style={{
              minHeight: 58,
              borderRadius: 20,
              backgroundColor: ritualSheet.field,
              flexDirection: "row",
              alignItems: "center",
              gap: 12,
              paddingHorizontal: 14,
              paddingVertical: 10,
            }}
          >
            <View style={{ flex: 1 }}>
              <Text
                numberOfLines={large ? undefined : 2}
                maxFontSizeMultiplier={largestWords}
                style={{ color: ritualSheet.ink, fontSize: 17, fontWeight: "600" }}
              >
                {item.title}
              </Text>
              {item.detail ? (
                <Text
                  maxFontSizeMultiplier={largestWords}
                  style={{ color: ritualSheet.secondary, fontSize: 15 }}
                >
                  {item.detail}
                </Text>
              ) : null}
            </View>
            {item.path ? <Chevron color={ritualSheet.secondary} /> : null}
          </Pressable>
        ))
      )}
    </View>
  );
}
