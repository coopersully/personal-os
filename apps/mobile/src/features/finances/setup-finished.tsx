import type { FinanceSetupVerdict } from "@personal-os/domain";
import * as Haptics from "expo-haptics";
import { router, Stack } from "expo-router";
import { useEffect } from "react";
import { Pressable, Text, View } from "react-native";
import Animated, {
  Easing,
  useAnimatedStyle,
  useReducedMotion,
  useSharedValue,
  withDelay,
  withRepeat,
  withSequence,
  withTiming,
} from "react-native-reanimated";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { Icon } from "../../components/icons";
import { inOwnApp } from "../../navigation/app-words";
import { spacing } from "../../theme";
import { useFinancePush } from "../notifications/finance-push-provider";
import { formatLocalDate, formatMoney } from "./presentation";

export interface FinishedSummary {
  verdict: FinanceSetupVerdict;
  currencyCode: string | null;
  payCount: number;
  billCount: number;
  planApproved: boolean;
}

const field = "#007f3d";
const deep = "#00552a";

/** The one sentence the finished screen repeats from the draft, or nothing when unknown. */
export function setupVerdictLine({
  verdict,
  currencyCode,
}: Pick<FinishedSummary, "verdict" | "currencyCode">) {
  if (verdict.state !== "estimate") return null;
  const amount = formatMoney(Math.abs(verdict.amountCents) / 100, currencyCode);
  const date = formatLocalDate(verdict.untilDate);
  return verdict.amountCents < 0
    ? `${amount} short by ${date}`
    : `About ${amount} left until ${date}`;
}

/**
 * Decorative completion for the required part of Finances setup. It reports only what the server
 * confirmed, then offers the optional agent setup or the workspace.
 */
export function FinanceSetupFinished({ summary }: { summary: FinishedSummary }) {
  const insets = useSafeAreaInsets();
  const reduced = useReducedMotion();
  const push = useFinancePush();
  const mark = useSharedValue(reduced ? 1 : 0);
  const aura = useSharedValue(reduced ? 1 : 0);
  useEffect(() => {
    void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => {});
    if (reduced) return;
    mark.value = withTiming(1, { duration: 520, easing: Easing.out(Easing.back(1.6)) });
    aura.value = withDelay(
      200,
      withRepeat(
        withSequence(
          withTiming(1, { duration: 1400, easing: Easing.inOut(Easing.quad) }),
          withTiming(0.6, { duration: 1400, easing: Easing.inOut(Easing.quad) }),
        ),
        3,
        true,
      ),
    );
  }, [aura, mark, reduced]);
  const markStyle = useAnimatedStyle(() => ({
    opacity: mark.value,
    transform: [{ scale: 0.6 + mark.value * 0.4 }],
  }));
  const auraStyle = useAnimatedStyle(() => ({
    opacity: 0.25 + aura.value * 0.35,
    transform: [{ scale: 0.85 + aura.value * 0.3 }],
  }));
  const line =
    summary.verdict.state === "estimate" && summary.verdict.billReviewRequired
      ? null
      : setupVerdictLine(summary);
  const chips = [
    summary.payCount
      ? `${summary.payCount} ${summary.payCount === 1 ? "paycheck" : "paychecks"} confirmed`
      : null,
    `${summary.billCount} ${summary.billCount === 1 ? "bill" : "bills"}`,
    summary.planApproved ? "Plan approved" : "No plan yet",
    push?.enabled ? "Notifications on" : null,
  ].filter((chip): chip is string => chip !== null);
  return (
    <View
      testID="finance-setup-finished"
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
          style={{ width: 180, height: 180, alignItems: "center", justifyContent: "center" }}
        >
          <Animated.View
            style={[
              {
                position: "absolute",
                width: 180,
                height: 180,
                borderRadius: 90,
                backgroundColor: "#a8e3c2",
              },
              auraStyle,
            ]}
          />
          <Animated.View
            style={[
              {
                width: 104,
                height: 104,
                borderRadius: 52,
                backgroundColor: "#ffffff",
                alignItems: "center",
                justifyContent: "center",
              },
              markStyle,
            ]}
          >
            <Icon name="check" size={56} color={field} />
          </Animated.View>
        </View>
        <Text
          accessibilityRole="header"
          style={{ color: "#ffffff", fontSize: 32, fontWeight: "700", letterSpacing: -0.8 }}
        >
          Finances is set up
        </Text>
        {line && (
          <Text style={{ color: "#e7f8ee", fontSize: 18, lineHeight: 24, textAlign: "center" }}>
            {line}
          </Text>
        )}
        <View
          style={{
            flexDirection: "row",
            flexWrap: "wrap",
            justifyContent: "center",
            gap: spacing.sm,
          }}
        >
          {chips.map((chip) => (
            <Text
              key={chip}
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
              {chip}
            </Text>
          ))}
        </View>
      </View>
      <View style={{ gap: spacing.sm }}>
        <Pressable
          accessibilityRole="button"
          onPress={() => router.replace("/finances")}
          style={{
            minHeight: 52,
            borderRadius: 26,
            backgroundColor: "#ffffff",
            alignItems: "center",
            justifyContent: "center",
          }}
        >
          <Text style={{ color: field, fontSize: 17, fontWeight: "700" }}>
            {inOwnApp("finances", "See your money", "Go to Finances")}
          </Text>
        </Pressable>
        <Pressable
          accessibilityRole="button"
          onPress={() => router.replace("/finance-automations")}
          style={{
            minHeight: 52,
            borderRadius: 26,
            alignItems: "center",
            justifyContent: "center",
          }}
        >
          <Text style={{ color: "#ffffff", fontSize: 17, fontWeight: "600" }}>Set up an agent</Text>
        </Pressable>
      </View>
    </View>
  );
}
