import { ApiClientError } from "@personal-os/api-client";
import { router } from "expo-router";
import {
  type PropsWithChildren,
  type ReactNode,
  useCallback,
  useContext,
  useEffect,
  useId,
  useRef,
} from "react";
import { ActivityIndicator, Platform, Pressable, Text, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { toast } from "sonner-native";
import { FormSave } from "../../components/forms/form-save";
import { Icon, type IconName } from "../../components/icons";
import { RecordRow } from "../../components/record-row";
import { Screen } from "../../components/screen";
import { radius, spacing, useTheme, workspaceColor } from "../../theme";
import { FinanceBrowserFrame } from "./browser-frame";
import { useFinanceRefresh } from "./data";

const refreshKeys: Record<string, readonly string[]> = {
  Overview: ["spending", "upcoming", "accounts", "recent-activity"],
  Spending: ["spending", "transactions", "spending-preferences"],
  Accounts: ["accounts"],
  Plan: ["budget-status", "budget", "upcoming", "accounts", "goals"],
  Assistant: [
    "conversation-readiness",
    "reviews",
    "action-reviews",
    "status",
    "activity",
    "conversation",
    "conversation-unread",
  ],
};
const noKeys: readonly string[] = [];
export function FinanceScreen({
  title,
  children,
  scroll = true,
  tabBar = false,
  browserPage = tabBar,
}: PropsWithChildren<{
  title: string;
  scroll?: boolean;
  /** Set on the five Finances tab pages; detail and editor routes open above the tabs. */
  tabBar?: boolean;
  /** Includes the browser chat route, which has no native tab of its own. */
  browserPage?: boolean;
}>) {
  useFinanceRefresh(refreshKeys[title] ?? noKeys);
  const t = useTheme();
  const frame = useContext(FinanceBrowserFrame);
  const showHeading = !browserPage || !frame?.shellTitle;
  const heading = (
    <Text
      accessibilityRole="header"
      style={{ color: t.ink, fontSize: 28, fontWeight: "700", flexShrink: 1 }}
    >
      {title}
    </Text>
  );
  return (
    <Screen
      chrome
      scroll={scroll}
      tabBar={tabBar}
      contentMaxWidth={frame?.shellTitle && browserPage ? 944 : undefined}
    >
      <View
        style={{ gap: spacing.lg, paddingTop: 8, ...(!scroll ? { flex: 1, minHeight: 0 } : {}) }}
      >
        {showHeading &&
          (frame?.inlineAction ? (
            <View
              style={{
                flexDirection: "row",
                alignItems: "center",
                justifyContent: "space-between",
                gap: spacing.sm,
              }}
            >
              {heading}
              {frame.inlineAction}
            </View>
          ) : (
            heading
          ))}
        {children}
      </View>
    </Screen>
  );
}
export function Copy({ children, secondary = false }: PropsWithChildren<{ secondary?: boolean }>) {
  const t = useTheme();
  return (
    <Text style={{ color: secondary ? t.secondary : t.ink, fontSize: 15, lineHeight: 21 }}>
      {children}
    </Text>
  );
}
export function Section({ title, children }: PropsWithChildren<{ title: string }>) {
  const t = useTheme();
  return (
    <View style={{ gap: spacing.sm, marginTop: spacing.sm }}>
      <Text accessibilityRole="header" style={{ color: t.ink, fontSize: 19, fontWeight: "600" }}>
        {title}
      </Text>
      {children}
    </View>
  );
}
export function Card({
  children,
  accent = false,
  rows = false,
}: PropsWithChildren<{ accent?: boolean; rows?: boolean }>) {
  const t = useTheme();
  return (
    <View
      style={{
        backgroundColor: accent ? (t.dark ? "#173b2a" : "#e4f1e8") : t.surface,
        borderRadius: radius.panel,
        paddingHorizontal: spacing.lg,
        paddingVertical: rows ? 2 : spacing.lg,
        gap: rows ? 0 : spacing.md,
      }}
    >
      {children}
    </View>
  );
}
export function FinanceRow({
  title,
  subtitle,
  value,
  icon = "receipt",
  leading,
  centered = false,
  valueTone,
  accessibilityHint,
  onPress,
}: {
  title: string;
  subtitle?: string;
  value?: string;
  icon?: IconName;
  leading?: ReactNode;
  centered?: boolean;
  valueTone?: "attention" | "incorrect";
  accessibilityHint?: string;
  onPress?: () => void;
}) {
  const t = useTheme();
  return (
    <RecordRow
      title={title}
      subtitle={subtitle}
      value={value}
      centered={centered}
      valueTone={valueTone}
      accessibilityHint={accessibilityHint}
      onPress={onPress}
      leading={leading ?? <Icon name={icon} color={workspaceColor(t, "finances")} />}
    />
  );
}

export function Metric({
  label,
  value,
  hint,
  onPress,
  compact = false,
  accent = false,
  children,
}: {
  compact?: boolean;
  accent?: boolean;
  children?: ReactNode;
  label: string;
  value: string;
  hint?: string;
  onPress?: () => void;
}) {
  const t = useTheme();
  const currency = value.match(/^([A-Z]{3})\s/);
  const content = (
    <Card accent={accent}>
      <View
        style={{ flexDirection: "row", flexWrap: "wrap", justifyContent: "space-between", gap: 8 }}
      >
        <Copy secondary>{label}</Copy>
        {currency && (
          <Text style={{ color: t.secondary, fontSize: 12, alignSelf: "center" }}>
            {currency[1]}
          </Text>
        )}
      </View>
      <Text
        style={{
          color: t.ink,
          fontSize: compact ? 22 : 30,
          fontWeight: "600",
          fontVariant: ["tabular-nums"],
        }}
      >
        {currency ? value.slice(currency[0].length) : value}
      </Text>
      {hint && <Copy secondary>{hint}</Copy>}
      {children}
    </Card>
  );
  return onPress ? (
    <Pressable accessibilityRole="button" onPress={onPress}>
      {content}
    </Pressable>
  ) : (
    content
  );
}
export function Segments<T extends string>({
  value,
  options,
  onChange,
}: {
  value: T;
  options: readonly T[];
  onChange: (value: T) => void;
}) {
  const t = useTheme();
  return (
    <View
      style={{
        flexDirection: "row",
        flexWrap: "wrap",
        backgroundColor: t.surface,
        borderRadius: radius.panel,
        padding: 4,
        gap: 4,
      }}
    >
      {options.map((option) => (
        <Pressable
          key={option}
          accessibilityRole="button"
          accessibilityState={{ selected: option === value }}
          onPress={() => onChange(option)}
          style={{
            flexGrow: 1,
            minHeight: 44,
            justifyContent: "center",
            alignItems: "center",
            paddingHorizontal: options.length >= 4 ? 8 : 12,
            borderRadius: radius.menu,
            backgroundColor: value === option ? t.canvas : "transparent",
          }}
        >
          <Text
            style={{
              color: value === option ? workspaceColor(t, "finances") : t.secondary,
              fontSize: 15,
              fontWeight: "600",
            }}
          >
            {option}
          </Text>
        </Pressable>
      ))}
    </View>
  );
}
const readNotices = new Map<string, unknown>();
const readHosts = new Map<string, Set<() => Promise<void>>>();
function retryRead(key: string) {
  void readHosts.get(key)?.values().next().value?.();
}

export function ReadState({
  query,
  children,
}: {
  query: {
    feedbackKey?: string;
    configurationMissing?: boolean;
    isPending: boolean;
    isError: boolean;
    error?: unknown;
    data: unknown;
    refetch: () => Promise<{ isError: boolean }>;
    isFetchNextPageError?: boolean;
    fetchNextPage?: () => Promise<{ isError: boolean }>;
  };
  children: ReactNode;
}) {
  const t = useTheme();
  const instanceId = useId();
  const toastId = query.feedbackKey ?? instanceId;
  const latest = useRef(query);
  latest.current = query;
  const busy = useRef(false);
  const retry = useCallback(async () => {
    if (busy.current) return;
    busy.current = true;
    toast.loading("Refreshing finance data…", { id: toastId });
    try {
      const current = latest.current;
      const result = await (current.isFetchNextPageError && current.fetchNextPage
        ? current.fetchNextPage()
        : current.refetch());
      if (!readHosts.has(toastId)) return;
      if (result.isError) throw new Error("Read failed");
      toast.success("Finance data refreshed", { id: toastId });
    } catch {
      if (readHosts.has(toastId))
        toast.error("Couldn’t refresh finance data", {
          id: toastId,
          action: { label: "Retry", onClick: () => retryRead(toastId) },
        });
    } finally {
      busy.current = false;
    }
  }, [toastId]);
  useEffect(() => {
    const hosts = readHosts.get(toastId) ?? new Set();
    hosts.add(retry);
    readHosts.set(toastId, hosts);
    return () => {
      hosts.delete(retry);
      if (!hosts.size) {
        readHosts.delete(toastId);
        readNotices.delete(toastId);
        toast.dismiss(toastId);
      }
    };
  }, [toastId, retry]);
  useEffect(() => {
    if (query.isError && query.error && !busy.current && readNotices.get(toastId) !== query.error) {
      readNotices.set(toastId, query.error);
      toast.error("Couldn’t load finance data", {
        id: toastId,
        action: { label: "Retry", onClick: () => retryRead(toastId) },
      });
    } else if (!query.isError && readNotices.has(toastId) && !busy.current) {
      readNotices.delete(toastId);
      toast.dismiss(toastId);
    }
  }, [query.isError, query.error, toastId]);
  if (query.configurationMissing)
    return (
      <FinanceRow
        title="Set your timezone"
        subtitle="Choose your account timezone to see spending and upcoming bills."
        icon="settings"
        onPress={() => router.navigate("/settings")}
      />
    );
  if (query.isPending)
    return (
      <ActivityIndicator
        color={t.secondary}
        accessibilityLabel="Loading finance data"
        style={{ padding: 24 }}
      />
    );
  const unavailable =
    query.error instanceof ApiClientError && [401, 403, 404].includes(query.error.status);
  if (query.isError && (!query.data || unavailable))
    return <FinanceRow title="Retry loading" icon="disconnected" onPress={() => void retry()} />;
  return <>{children}</>;
}

/** The capture button of a Finance tab, lifted clear of the native tab bar. */
export function FinanceFloatingAdd({ label, onPress }: { label: string; onPress: () => void }) {
  const insets = useSafeAreaInsets();
  return (
    <View
      pointerEvents="box-none"
      style={{
        position: "absolute",
        left: 0,
        right: 0,
        bottom: Platform.OS === "ios" ? 96 - Math.max(insets.bottom, 16) : 0,
      }}
    >
      <FormSave
        workspace="finances"
        keyboardOffset={0}
        label={label}
        icon="add"
        disabled={false}
        onPress={onPress}
      />
    </View>
  );
}
