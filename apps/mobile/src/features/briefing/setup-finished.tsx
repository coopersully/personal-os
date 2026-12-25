import { formatMorningMinute, type TodayMorningBriefing } from "@personal-os/domain";
import * as Haptics from "expo-haptics";
import { router, Stack } from "expo-router";
import { useEffect } from "react";
import { Text, View } from "react-native";
import { spacing, useTheme } from "../../theme";
import { SetupArc, SetupSky, SkyButton, setupSky } from "../auth/setup-sky";
import { useTodaySetup } from "./setup-data";

/** What the saved morning briefing will do, in one or two sentences. */
export function briefingLine({ enabled, minute }: TodayMorningBriefing) {
  return enabled
    ? `Your first briefing comes tomorrow at ${formatMorningMinute(minute)}. One notification a day, even on quiet days.`
    : "Your morning briefing is off. You can turn it on in Settings.";
}

/** The end of setup, in the same sky it opened with. Then straight to Today. */
export function TodaySetupFinished() {
  const setup = useTodaySetup().data;
  const { ink, quiet } = setupSky.day;
  useEffect(() => {
    void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => {});
  }, []);
  return (
    <View testID="today-setup-finished" style={{ flex: 1 }}>
      <Stack.Screen
        options={{ headerShown: false, gestureEnabled: false, statusBarStyle: "dark" }}
      />
      <SetupSky sky="day">
        <SetupArc sky="day" />
        <View style={{ flex: 1, minHeight: 60 }} />
        <Text
          accessibilityRole="header"
          maxFontSizeMultiplier={1.4}
          style={{
            color: ink,
            fontSize: 46,
            lineHeight: 48,
            fontWeight: "700",
            letterSpacing: -1.4,
          }}
        >
          You’re set up
        </Text>
        <Text
          style={{ color: quiet, fontSize: 18, lineHeight: 25, marginTop: 10, marginBottom: 28 }}
        >
          {setup ? briefingLine(setup.morningBriefing) : "Today is ready when you are."}
        </Text>
        <View style={{ flexDirection: "row", gap: 10 }}>
          <SkyButton
            glass
            grow={1}
            label="Add widgets"
            onPress={() => router.push("/today-widgets")}
          />
          <SkyButton grow={1.4} label="Open Today" onPress={() => router.replace("/")} />
        </View>
      </SetupSky>
    </View>
  );
}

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
