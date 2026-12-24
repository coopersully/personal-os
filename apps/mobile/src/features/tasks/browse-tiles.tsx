import { router } from "expo-router";
import { Pressable, Text, useWindowDimensions, View } from "react-native";
import { Icon, type IconName } from "../../components/icons";
import { spacing, useTheme, withAlpha } from "../../theme";
import { useGoals } from "./goal-data";
import { useHabits } from "./habit-data";
import { listTint } from "./list-presentation";
import { habitPace } from "./picture-logic";

export type BrowseTile = {
  label: string;
  icon: IconName;
  color: string;
  /** One fact, or undefined while it is unread. */
  status?: string | undefined;
  press: () => void;
};

/** For a list with nothing going: empty, all paused, or over. */
function idleStatus<T>(records: readonly T[], over: (record: T) => boolean) {
  if (!records.length) return "None yet";
  return records.every(over) ? "None active" : "All paused";
}

/** iPhone Browse: two tiles in a row, each with one true line about what is behind it. */
export function BrowseTiles({ tiles }: { tiles: BrowseTile[] }) {
  const t = useTheme();
  // Accessibility text sizes need the whole width for one word.
  const large = useWindowDimensions().fontScale > 1.4;
  const habits = useHabits({ optional: true });
  const goals = useGoals({ optional: true });
  const pace = habits.data && habitPace(habits.data.habits);
  const active = goals.data?.filter((goal) => goal.status === "active").length;
  const all: BrowseTile[] = [
    {
      label: "Habits",
      icon: "refresh",
      color: "#007f3d",
      status:
        pace &&
        (pace.going
          ? pace.onTrack
            ? `${pace.onTrack} of ${pace.going} on track`
            : `${pace.left} left this week`
          : idleStatus(habits.data?.habits ?? [], (habit) => habit.archived)),
      press: () => router.navigate("/tasks/habits"),
    },
    {
      label: "Goals",
      icon: "flag",
      color: "#a06a00",
      status:
        active === undefined
          ? undefined
          : active
            ? `${active} going`
            : idleStatus(goals.data ?? [], (goal) => goal.status === "completed"),
      press: () => router.navigate("/tasks/goals"),
    },
    ...tiles,
  ];
  return (
    <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 10, marginBottom: spacing.xl }}>
      {all.map(({ label, icon, color, status, press }) => {
        const tint = listTint(color, t.dark, color);
        return (
          <Pressable
            key={label}
            accessibilityRole="button"
            accessibilityLabel={label}
            accessibilityValue={status ? { text: status } : undefined}
            onPress={press}
            style={({ pressed }) => ({
              flexGrow: 1,
              flexBasis: large ? "100%" : "45%",
              minHeight: 112,
              padding: 14,
              gap: spacing.md,
              justifyContent: "space-between",
              borderRadius: 22,
              borderCurve: "continuous",
              backgroundColor: withAlpha(tint, t.dark ? 0.2 : 0.14),
              opacity: pressed ? 0.6 : 1,
            })}
          >
            <Icon name={icon} size={24} color={tint} />
            <View>
              <Text style={{ color: t.ink, fontSize: 17, fontWeight: "600" }}>{label}</Text>
              {/* The line keeps its height, so a tile doesn't grow when its fact arrives. */}
              <Text style={{ color: t.secondary, fontSize: 14 }}>{status ?? " "}</Text>
            </View>
          </Pressable>
        );
      })}
    </View>
  );
}
