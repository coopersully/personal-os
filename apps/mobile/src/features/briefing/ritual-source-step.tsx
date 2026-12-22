import {
  type RitualSourceData,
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
import { Icon } from "../../components/icons";
import { radius, spacing, useTheme } from "../../theme";
import { useAuth } from "../auth/context";
import { InboxStack, type InboxWorkspace } from "../decisions/inbox-stack";
import { glanceKey, openGlancePath } from "./live-data";

/**
 * The choices a chart puts in front of the person. Morning keeps to what shapes the day; evening
 * is the review time for choices that lose nothing by waiting, so it adds Finances.
 */
export function chartWorkspaces(template: RitualTemplate | null | undefined): InboxWorkspace[] {
  return template === "morning" ? ["calendar", "tasks"] : ["calendar", "tasks", "finances"];
}

/** Choices come from agents, so a chart shows none until one is connected. */
export function useChartChoices(wanted: boolean) {
  const { session, state } = useAuth();
  const owner = state.user?.id;
  const glance = useQuery({
    queryKey: glanceKey(owner),
    queryFn: () => session.api().getTodayGlance(),
    enabled: !!owner && wanted,
    staleTime: 30_000,
    meta: { scopedReadFeedback: true },
  });
  return wanted && glance.data?.agentConnected === true;
}

/**
 * A Show step (a live, read-only view of one source) or a Decide step in the ritual sheet. Decide
 * answers its choices here, one card at a time, then lists other needs as links. Tapping a row
 * closes the sheet and opens the record.
 */
export function RitualSourceStepRow({
  step,
  template,
  done,
  onDone,
  onOpen,
}: {
  step: RitualStep & { source: RitualStepSource };
  template?: RitualTemplate | null | undefined;
  done: boolean;
  onDone: () => void;
  /** Closes the sheet before a row opens its record. */
  onOpen: () => void;
}) {
  const t = useTheme();
  const { session, state } = useAuth();
  const owner = state.user?.id;
  const reads = ritualSourceReads(step.source);
  const query = useQuery({
    queryKey: ["today", owner, "ritual-source", reads],
    queryFn: async (): Promise<RitualSourceData> => {
      const api = session.api();
      return reads === "finance"
        ? { finance: await api.getFinanceGlance() }
        : { today: await api.getTodayGlance() };
    },
    enabled: !!owner,
    staleTime: 60_000,
  });
  const decide = ritualStepType(step) === "decide";
  const answers = useChartChoices(decide);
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
  return (
    <View accessibilityLabel={step.label} style={{ gap: spacing.xs }}>
      <Text style={{ color: t.ink, fontSize: 16, fontWeight: "600" }}>
        {step.optional ? `${step.label} (optional)` : step.label}
      </Text>
      {answers && (
        <InboxStack
          onWaiting={setWaiting}
          workspaces={step.source === "today.needs_you" ? chartWorkspaces(template) : ["finances"]}
        />
      )}
      {query.isError ? (
        <Text style={{ color: t.secondary }}>Couldn’t load this right now.</Text>
      ) : !view ? (
        <ActivityIndicator accessibilityLabel="Loading" />
      ) : view.items.length === 0 ? (
        (!answers || waiting === 0) && <Text style={{ color: t.secondary }}>{view.empty}</Text>
      ) : (
        view.items.map((item) => (
          <Pressable
            key={item.id}
            accessibilityRole="link"
            accessibilityLabel={item.detail ? `${item.title}, ${item.detail}` : item.title}
            disabled={!item.path}
            onPress={() => {
              if (!item.path) return;
              onOpen();
              openGlancePath(item.path);
            }}
            style={{
              minHeight: 44,
              flexDirection: "row",
              alignItems: "center",
              gap: spacing.sm,
              paddingHorizontal: spacing.md,
              borderRadius: radius.control,
              backgroundColor: t.surface,
            }}
          >
            <View style={{ flex: 1 }}>
              <Text style={{ color: t.ink, fontSize: 15 }} numberOfLines={1}>
                {item.title}
              </Text>
              {item.detail ? (
                <Text style={{ color: t.secondary, fontSize: 13 }}>{item.detail}</Text>
              ) : null}
            </View>
            {item.path ? <Icon name="chevron" color={t.secondary} size={16} /> : null}
          </Pressable>
        ))
      )}
      {decide ? (
        <Pressable
          accessibilityRole="button"
          accessibilityState={{ disabled: done }}
          disabled={done}
          onPress={onDone}
          style={{
            minHeight: 44,
            alignSelf: "flex-start",
            justifyContent: "center",
            paddingHorizontal: spacing.md,
            borderRadius: 99,
            backgroundColor: done ? t.surface : t.ink,
          }}
        >
          <Text style={{ color: done ? t.secondary : t.canvas, fontWeight: "600" }}>
            {done ? "Decided" : "Done deciding"}
          </Text>
        </Pressable>
      ) : null}
    </View>
  );
}
