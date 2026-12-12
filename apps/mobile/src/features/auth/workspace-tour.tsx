import { useState } from "react";
import { Pressable, Text, View } from "react-native";
import { useReducedMotion } from "react-native-reanimated";
import { useTheme } from "../../theme";
import { TourPhone } from "./tour-phone";

const pages = [
  [
    "Meet nohmi",
    "nohmi gives your agent a place to work alongside you. Connect it during setup, then tell it what you’d like taken off your plate.",
  ],
  [
    "Tasks",
    "Ask your agent to break a loose plan into tasks. Open Tasks to see what’s left or change a due date.",
  ],
  [
    "Calendar",
    "Ask your agent to find time for a task. Review the proposed block alongside the plans you already have.",
  ],
  ["Mail", "Give your agent a thread and ask for a draft. Review the wording before you send it."],
  [
    "Finances",
    "Your agent can flag a purchase it can’t confidently categorize. Review its suggestion against the transaction.",
  ],
  [
    "Today at a glance",
    "Today brings your schedule, tasks and decisions together. Open a decision to see what your agent needs from you.",
  ],
] as const;

export const tourTitles = pages.map(([title]) => title);
export function WorkspaceTour({ page }: { page: number }) {
  const t = useTheme();
  const reduced = useReducedMotion();
  const [play, replay] = useState(0);
  const [, copy] = pages[page] ?? pages[0];
  return (
    <View style={{ gap: 20 }}>
      <Text style={{ fontSize: 19, lineHeight: 27, color: t.ink }}>{copy}</Text>
      <TourPhone key={`${page}-${play}`} page={page} reduced={reduced} />
      <View style={{ flexDirection: "row", alignItems: "center", justifyContent: "space-between" }}>
        <Text style={{ color: t.secondary }}>
          Example {page + 1} of {pages.length}
        </Text>
        {!reduced && (
          <Pressable
            accessibilityRole="button"
            onPress={() => replay((n) => n + 1)}
            style={{ minHeight: 44, justifyContent: "center", alignSelf: "flex-start" }}
          >
            <Text style={{ color: t.information, fontWeight: "600" }}>Replay example</Text>
          </Pressable>
        )}
      </View>
    </View>
  );
}
