import { formatMorningMinute, type TodaySetupAgents } from "@personal-os/domain";
import * as Haptics from "expo-haptics";
import { router, Stack } from "expo-router";
import { useEffect } from "react";
import { Pressable, Share, Text, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { actionToast } from "../../components/action-toast";
import { Icon } from "../../components/icons";
import { spacing, useTheme } from "../../theme";
import { useAuth } from "../auth/context";
import { useTodaySetup } from "./setup-data";

const field = "#1d4ed8";

type Offer = { key: string; label: string; open: () => void };

/**
 * One row for each agent that isn't added yet, nohmi first (decided December 8).
 */
export function agentOffers(
  agents: TodaySetupAgents | undefined,
  shareCoordinator: () => void,
): Offer[] {
  if (!agents)
    return [
      { key: "any", label: "Add an agent", open: () => router.push("/settings/agents/setup") },
    ];
  const offers: Offer[] = [];
  if (!agents.coordinator)
    offers.push({ key: "coordinator", label: "Add nohmi", open: shareCoordinator });
  if (!agents.mail)
    offers.push({
      key: "mail",
      label: "Add the Mail agent",
      open: () => router.push("/mail/managed"),
    });
  if (!agents.finances)
    offers.push({
      key: "finances",
      label: "Add the Finances agent",
      open: () => router.push("/finance-automations"),
    });
  if (!agents.tasks)
    offers.push({
      key: "tasks",
      label: "Add the Tasks agent",
      open: () => router.push("/tasks/agent"),
    });
  if (!agents.calendar)
    offers.push({
      key: "calendar",
      label: "Add the Calendar agent",
      open: () => router.push("/calendar/agent"),
    });
  return offers;
}
const deep = "#1e3a8a";

/**
 * "You're set up": the end of Today setup, shaped like the Finances finish. It states only the
 * saved morning briefing setting, then offers the widget walkthrough or adding an agent.
 */
export function TodaySetupFinished() {
  const insets = useSafeAreaInsets();
  const setup = useTodaySetup().data;
  const { session } = useAuth();
  const shareCoordinator = () =>
    void session
      .api()
      .getCoordinatorHostSetup()
      .then(({ bootstrap }) => Share.share({ message: bootstrap }))
      .catch((error: unknown) =>
        actionToast("Couldn’t share the message").error(
          error instanceof Error && error.message ? error.message : "Try again in a moment.",
        ),
      );
  useEffect(() => {
    void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => {});
  }, []);
  const briefing = setup
    ? setup.morningBriefing.enabled
      ? `Morning briefing at ${formatMorningMinute(setup.morningBriefing.minute)}`
      : "Morning briefing off"
    : null;
  const button = (label: string, onPress: () => void, primary = false) => (
    <Pressable
      accessibilityRole="button"
      onPress={onPress}
      style={{
        minHeight: 52,
        borderRadius: 26,
        backgroundColor: primary ? "#ffffff" : "transparent",
        alignItems: "center",
        justifyContent: "center",
      }}
    >
      <Text style={{ color: primary ? field : "#ffffff", fontSize: 17, fontWeight: "700" }}>
        {label}
      </Text>
    </Pressable>
  );
  return (
    <View
      testID="today-setup-finished"
      style={{
        flex: 1,
        backgroundColor: field,
        paddingTop: insets.top + spacing.xl,
        paddingBottom: Math.max(insets.bottom, 16),
        paddingHorizontal: 24 + Math.max(insets.left, insets.right),
      }}
    >
      <Stack.Screen options={{ headerShown: false, gestureEnabled: false }} />
      <View style={{ flex: 1, alignItems: "center", justifyContent: "center", gap: spacing.lg }}>
        <View
          accessible={false}
          importantForAccessibility="no-hide-descendants"
          style={{
            width: 104,
            height: 104,
            borderRadius: 52,
            backgroundColor: "#ffffff",
            alignItems: "center",
            justifyContent: "center",
          }}
        >
          <Icon name="check" size={56} color={field} />
        </View>
        <Text
          accessibilityRole="header"
          style={{ color: "#ffffff", fontSize: 32, fontWeight: "700", letterSpacing: -0.8 }}
        >
          You're set up
        </Text>
        {briefing && (
          <Text
            style={{
              color: "#ffffff",
              backgroundColor: deep,
              borderRadius: 999,
              overflow: "hidden",
              paddingHorizontal: 12,
              paddingVertical: 6,
              fontSize: 14,
              fontWeight: "600",
            }}
          >
            {briefing}
          </Text>
        )}
      </View>
      <View style={{ gap: spacing.sm }}>
        {button("Go to Today", () => router.replace("/"), true)}
        {button("Set up widgets", () => router.push("/today-widgets"))}
        {agentOffers(setup?.agents, shareCoordinator).map((offer) => (
          <View key={offer.key}>{button(offer.label, offer.open)}</View>
        ))}
      </View>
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
