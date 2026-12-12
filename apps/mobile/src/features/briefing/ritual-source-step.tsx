import {
  type RitualSourceData,
  type RitualStep,
  type RitualStepSource,
  ritualSourceReads,
  ritualSourceView,
  ritualStepType,
} from "@personal-os/domain";
import { useQuery } from "@tanstack/react-query";
import { ActivityIndicator, Pressable, Text, View } from "react-native";
import { Icon } from "../../components/icons";
import { radius, spacing, useTheme } from "../../theme";
import { useAuth } from "../auth/context";
import { WeeklyPlan } from "../tasks/weekly-plan";
import { openGlancePath } from "./live-data";

/**
 * A Show step (a live, read-only view of one source) or a Decide step (what waits on you there,
 * finished with Done) in the ritual sheet. Tapping a row closes the sheet and opens the record.
 */
export function RitualSourceStepRow({
  step,
  done,
  onDone,
  onOpen,
}: {
  step: RitualStep & { source: RitualStepSource };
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
    enabled: !!owner && step.source !== "tasks.weekly_plan",
    staleTime: 60_000,
  });
  const view = query.data ? ritualSourceView(step.source, query.data) : null;
  const decide = ritualStepType(step) === "decide";
  return (
    <View accessibilityLabel={step.label} style={{ gap: spacing.xs }}>
      <Text style={{ color: t.ink, fontSize: 16, fontWeight: "600" }}>
        {step.optional ? `${step.label} (optional)` : step.label}
      </Text>
      {step.source === "tasks.weekly_plan" ? (
        done ? null : (
          <WeeklyPlan />
        )
      ) : query.isError ? (
        <Text style={{ color: t.secondary }}>Couldn’t load this right now.</Text>
      ) : !view ? (
        <ActivityIndicator accessibilityLabel="Loading" />
      ) : view.items.length === 0 ? (
        <Text style={{ color: t.secondary }}>{view.empty}</Text>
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
