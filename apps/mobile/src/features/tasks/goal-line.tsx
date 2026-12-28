import type { Task } from "@personal-os/domain";
import { router } from "expo-router";
import { Pressable, Text, View } from "react-native";
import { Chevron } from "../../components/chevron";
import { Icon } from "../../components/icons";
import { spacing, touchTarget, useTheme } from "../../theme";
import { useGoals } from "./goal-data";
import { goalForTask } from "./goal-logic";
import { Section } from "./ui";

/** The one goal a task moves, directly or through its project. Nothing shows without one. */
export function TaskGoalLine({ task, disabled }: { task: Task; disabled: boolean }) {
  const t = useTheme();
  const goal = goalForTask(useGoals({ optional: true }).data ?? [], task);
  if (!goal) return null;
  return (
    <Section>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={`Goal, ${goal.title}`}
        accessibilityState={{ disabled }}
        disabled={disabled}
        onPress={() => router.push({ pathname: "/task-goal", params: { id: goal.id } })}
        style={({ pressed }) => ({
          minHeight: touchTarget,
          paddingHorizontal: spacing.lg,
          paddingVertical: spacing.sm,
          flexDirection: "row",
          alignItems: "center",
          gap: spacing.md,
          opacity: pressed ? 0.6 : 1,
        })}
      >
        <Icon name="target" size={20} color={t.secondary} />
        <View style={{ flex: 1, minWidth: 0 }}>
          <Text style={{ color: t.ink, fontSize: 17 }}>{goal.title}</Text>
        </View>
        <Chevron />
      </Pressable>
    </Section>
  );
}
