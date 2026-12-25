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
import { Platform, Pressable, Text, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { actionToast, dismissToast } from "../../components/action-toast";
import { Chevron } from "../../components/chevron";
import { Copy, PageTitle, SectionTitle } from "../../components/copy";
import { FormSave } from "../../components/forms/form-save";
import { Icon, type IconName } from "../../components/icons";
import { Arrive } from "../../components/motion";
import { Placeholder } from "../../components/placeholder";
import { RecordRow } from "../../components/record-row";
import type { RowAction } from "../../components/row-action-button";
import { Screen } from "../../components/screen";
import { useShellTitle } from "../../components/shell-title";
import { useShown } from "../../navigation/shown";
import { radius, spacing, tabular, touchTarget, useTheme, workspaceColor } from "../../theme";
import { FinanceBrowserFrame } from "./browser-frame";
import { useFinanceRefresh } from "./data";

const refreshKeys: Record<string, readonly string[]> = {
  Overview: ["spending", "upcoming", "accounts", "recent-activity", "payday", "glance"],
  Payday: ["payday"],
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
/** Every Finances page rereads its own records when the person returns to it. */
export const useFinancePageRefresh = (title: string) =>
  useFinanceRefresh(refreshKeys[title] ?? noKeys);
export const financeReads = ["finances"];
export function FinanceScreen({
  title,
  children,
  scroll = true,
  tabBar = false,
  browserPage = tabBar,
  editor = false,
}: PropsWithChildren<{
  title: string;
  scroll?: boolean;
  /** Set on the five Finances tab pages; detail and editor routes open above the tabs. */
  tabBar?: boolean;
  /** Includes the browser chat route, which has no native tab of its own. */
  browserPage?: boolean;
  /** Holds a draft, so it has no pull to refresh. */
  editor?: boolean;
}>) {
  useFinancePageRefresh(title);
  const frame = useContext(FinanceBrowserFrame);
  const titled = useShellTitle();
  const showHeading = !browserPage || !(frame?.shellTitle || titled);
  const heading = <PageTitle>{title}</PageTitle>;
  return (
    <Screen
      chrome
      scroll={scroll}
      tabBar={tabBar}
      refreshScope={editor ? undefined : financeReads}
      contentMaxWidth={(frame?.shellTitle || titled) && browserPage ? 944 : undefined}
    >
      <View
        style={{ gap: spacing.lg, paddingTop: 8, ...(!scroll ? { flex: 1, minHeight: 0 } : {}) }}
      >
        {!showHeading && frame?.inlineAction ? (
          <View style={{ alignItems: "flex-end" }}>{frame.inlineAction}</View>
        ) : null}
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
export { Copy } from "../../components/copy";
/** Returns from a part of a page to the page: its arrow points back, unlike a row that opens. */
export function BackRow({ title, onPress }: { title: string; onPress: () => void }) {
  const t = useTheme();
  return (
    <Pressable
      accessibilityRole="button"
      onPress={onPress}
      style={({ pressed }) => ({
        flexDirection: "row",
        alignItems: "center",
        gap: spacing.sm,
        minHeight: touchTarget,
        opacity: pressed ? 0.6 : 1,
      })}
    >
      <Chevron testID="back-arrow" direction="left" size="button" color={t.ink} />
      <Text style={{ flex: 1, color: t.ink, fontSize: 16, fontWeight: "600" }}>{title}</Text>
    </Pressable>
  );
}
/** The small + that adds a record to the list it heads. */
export function AddControl({ label, onPress }: { label: string; onPress: () => void }) {
  const t = useTheme();
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      onPress={onPress}
      style={({ pressed }) => ({
        width: touchTarget,
        height: touchTarget,
        alignItems: "center",
        justifyContent: "center",
        opacity: pressed ? 0.6 : 1,
      })}
    >
      <View
        style={{
          width: 40,
          height: 32,
          borderRadius: 18,
          alignItems: "center",
          justifyContent: "center",
          backgroundColor: t.surface,
        }}
      >
        <Icon name="add" size={16} color={t.secondary} />
      </View>
    </Pressable>
  );
}
export function Section({
  title,
  action,
  beside = false,
  children,
}: PropsWithChildren<{
  title: string;
  /** Puts the action right after the title, clear of the round button at the page's right edge. */
  beside?: boolean;
  /** A text action at the end of the heading's line. */
  action?: ReactNode;
}>) {
  return (
    <Arrive style={{ gap: spacing.sm, marginTop: spacing.sm }}>
      {action ? (
        <View
          style={{
            flexDirection: "row",
            flexWrap: "wrap",
            alignItems: "center",
            justifyContent: beside ? "flex-start" : "space-between",
            // The action pads its own label; this ends the word on the page's edge.
            marginRight: -spacing.md,
          }}
        >
          <SectionTitle>{title}</SectionTitle>
          {action}
        </View>
      ) : (
        <SectionTitle>{title}</SectionTitle>
      )}
      {children}
    </Arrive>
  );
}
export function Card({ children, rows = false }: PropsWithChildren<{ rows?: boolean }>) {
  const t = useTheme();
  return (
    <Arrive
      style={{
        backgroundColor: t.surface,
        borderRadius: radius.panel,
        paddingHorizontal: spacing.lg,
        paddingVertical: rows ? 2 : spacing.lg,
        gap: rows ? 0 : spacing.md,
      }}
    >
      {children}
    </Arrive>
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
  hold,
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
  /** Pressing and holding the row, or right-clicking it, opens these. */
  hold?: readonly RowAction[] | undefined;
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
      hold={hold}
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
  children,
}: {
  compact?: boolean;
  children?: ReactNode;
  label: string;
  value: string;
  hint?: string;
  onPress?: () => void;
}) {
  const t = useTheme();
  const currency = value.match(/^([A-Z]{3})\s/);
  const content = (
    <Card>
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
          ...tabular,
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
export { Segments } from "../../components/segments";

const readNotices = new Map<string, unknown>();
const readHosts = new Map<string, Set<() => Promise<void>>>();
function retryRead(key: string) {
  void readHosts.get(key)?.values().next().value?.();
}

/** Whether a read has something to show, rather than its placeholder or a way to try again. */
export function readShown(query: {
  isPending: boolean;
  isError: boolean;
  error?: unknown;
  data: unknown;
}) {
  const unavailable =
    query.error instanceof ApiClientError && [401, 403, 404].includes(query.error.status);
  return !query.isPending && !(query.isError && (!query.data || unavailable));
}

export function ReadState({
  query,
  children,
  notifyErrors = true,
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
  /** A containing action may already own feedback for this exact read failure. */
  notifyErrors?: boolean;
}) {
  const instanceId = useId();
  const toastId = query.feedbackKey ?? instanceId;
  const latest = useRef(query);
  latest.current = query;
  const busy = useRef(false);
  const retry = useCallback(async () => {
    if (busy.current) return;
    busy.current = true;
    actionToast("Refreshing finance data…").loading({ id: toastId });
    try {
      const current = latest.current;
      const result = await (current.isFetchNextPageError && current.fetchNextPage
        ? current.fetchNextPage()
        : current.refetch());
      if (!readHosts.has(toastId)) return;
      if (result.isError) throw new Error("Read failed");
      actionToast("Finance data refreshed").success({ id: toastId });
    } catch {
      if (readHosts.has(toastId))
        actionToast("Couldn’t refresh finance data").problem({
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
        dismissToast(toastId);
      }
    };
  }, [toastId, retry]);
  // Only the page on screen says what failed. Opened again, it says so then.
  const shown = useShown();
  useEffect(() => {
    if (!shown) return;
    if (
      notifyErrors &&
      query.isError &&
      query.error &&
      !busy.current &&
      readNotices.get(toastId) !== query.error
    ) {
      readNotices.set(toastId, query.error);
      actionToast("Couldn’t load finance data").problem({
        id: toastId,
        action: { label: "Retry", onClick: () => retryRead(toastId) },
      });
    } else if (!query.isError && readNotices.has(toastId) && !busy.current) {
      readNotices.delete(toastId);
      dismissToast(toastId);
    }
  }, [query.isError, query.error, toastId, notifyErrors, shown]);
  if (query.configurationMissing)
    return (
      <FinanceRow
        title="Set your timezone"
        subtitle="Choose your account timezone to see spending and upcoming bills."
        icon="settings"
        onPress={() => router.navigate("/settings")}
      />
    );
  if (query.isPending) return <Placeholder label="Loading finance data" />;
  if (!readShown(query))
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
