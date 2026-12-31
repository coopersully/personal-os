import { Stack } from "expo-router";
import { Text, View } from "react-native";
import { spacing, useTheme } from "../../theme";

const widgetSteps = [
  "Touch and hold an empty area of your Home Screen until the apps jiggle.",
  "Tap Edit in the top corner, then Add Widget.",
  "Search for nohmi and choose a size.",
  "Tap Add Widget, then Done.",
  "For the Lock Screen, touch and hold it, tap Customize, choose Lock Screen and add nohmi.",
];

/**
 * A static walkthrough for adding nohmi widgets. It names only the widgets the bundle registers,
 * and says plainly that they can show titles and names on the Lock Screen.
 */
export function TodayWidgetsWalkthrough() {
  const t = useTheme();
  return (
    <View style={{ flex: 1, padding: spacing.lg, gap: spacing.md, backgroundColor: t.canvas }}>
      <Stack.Screen options={{ title: "Widgets" }} />
      <Text style={{ color: t.secondary, fontSize: 15 }}>
        Mail widgets show what needs you and who you’re waiting on. Calendar widgets show what’s
        next. On the Lock Screen they can show event titles and sender names, so add them there only
        if that’s fine with you.
      </Text>
      {widgetSteps.map((step, index) => (
        <Text key={step} style={{ color: t.ink, fontSize: 15, lineHeight: 21 }}>
          {index + 1}. {step}
        </Text>
      ))}
    </View>
  );
}
