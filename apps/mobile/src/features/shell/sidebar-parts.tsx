import { useUnstableGlobalHref } from "expo-router";
import type { PropsWithChildren } from "react";
import { Pressable, StyleSheet, Text, View } from "react-native";
import { Chevron } from "../../components/chevron";
import { Icon, type IconName } from "../../components/icons";
import type { WorkspaceWithPages } from "../../navigation/workspace-pages";
import { radius, tabular, useTheme, withAlpha, workspaceColor } from "../../theme";
import { drawnKeys, isApple } from "../notes/shortcuts";
import { leavePage } from "./leave-page";
import { shellNavigate } from "./navigate";
import { usePersistedFlag } from "./persisted-flag";

/** The address keys that choose a sidebar destination; filters and open records do not. */
const scopeKeys = ["view", "unread", "archive", "list", "project"] as const;
/** The page a section opens without a written view. */
const defaultViews: Record<string, string> = {
  "/finances/plan": "Budget",
  "/finances/assistant": "For you",
  "/mail": "all",
};

function scopeOf(href: string) {
  const url = new URL(href || "/", "https://nohmi.invalid");
  const scope = scopeKeys.map((key) => {
    const value = url.searchParams.get(key) ?? "";
    return key === "view" && value === defaultViews[url.pathname] ? "" : value;
  });
  // An open note is a destination of its own.
  const note =
    url.pathname === "/notes/page"
      ? (url.searchParams.get("id") ?? url.searchParams.get("day"))
      : null;
  return JSON.stringify([url.pathname, ...scope, note]);
}

/** Whether `href` is the destination on screen, whatever filters or record are open in it. */
export const sidebarSelected = (href: string, location: string) =>
  scopeOf(href) === scopeOf(location);

export type Destination = {
  label: string;
  icon: IconName;
  href: string;
  count?: number | undefined;
  /** Replaces the count, for a badge with its own words. */
  badge?: { value: string; label: string } | undefined;
  /** The keys that open it too. */
  keys?: string;
};

export function useDestination(
  owner: WorkspaceWithPages,
  { label, href, count, badge }: Destination,
) {
  const t = useTheme();
  const location = useUnstableGlobalHref();
  const selected = sidebarSelected(href, location);
  const value = badge?.value ?? count?.toLocaleString("en-US");
  const spoken = badge?.label ?? value;
  return {
    t,
    tint: workspaceColor(t, owner),
    selected,
    value,
    link: {
      accessibilityRole: "link" as const,
      accessibilityLabel: spoken ? `${label}, ${spoken}` : label,
      "aria-current": selected ? ("page" as const) : undefined,
      onPress: () => leavePage(() => shellNavigate(href)),
    },
  };
}

/** A workspace's main destination, filled with its color while it is open. */
export function SidebarCard({
  owner,
  wide = false,
  ...item
}: Destination & { owner: WorkspaceWithPages; wide?: boolean }) {
  const { t, tint, selected, value, link } = useDestination(owner, item);
  const ink = selected ? t.canvas : t.ink;
  const icon = <Icon name={item.icon} size={20} filled={selected} color={selected ? ink : tint} />;
  const count = value ? (
    <Text style={[styles.cardCount, tabular, { color: ink }]}>{value}</Text>
  ) : null;
  const label = (
    <Text numberOfLines={1} style={[wide ? styles.cardTitle : styles.cardLabel, { color: ink }]}>
      {item.label}
    </Text>
  );
  return (
    <Pressable
      {...link}
      style={({ pressed }) => [
        styles.card,
        wide ? styles.wideCard : styles.halfCard,
        { backgroundColor: selected ? tint : withAlpha(tint, pressed ? 0.24 : 0.14) },
      ]}
    >
      {wide ? (
        <>
          {icon}
          {label}
          {count}
        </>
      ) : (
        <>
          <View style={styles.cardTop}>
            {icon}
            {count}
          </View>
          {label}
        </>
      )}
    </Pressable>
  );
}

/** The quiet end of a sidebar: what it holds that nobody looks for every day. */
export function SidebarFoot({ children }: PropsWithChildren) {
  return <View style={styles.foot}>{children}</View>;
}

export function SidebarRow({ owner, ...item }: Destination & { owner: WorkspaceWithPages }) {
  const { t, tint, selected, value, link } = useDestination(owner, item);
  return (
    <Pressable
      {...link}
      style={({ pressed }) => [
        styles.row,
        (selected || pressed) && { backgroundColor: withAlpha(tint, 0.16) },
      ]}
    >
      <Icon name={item.icon} size={17} filled={selected} color={selected ? tint : t.secondary} />
      <Text numberOfLines={1} style={[styles.rowLabel, { color: selected ? t.ink : t.secondary }]}>
        {item.label}
      </Text>
      {item.badge ? (
        <Text style={[styles.badge, { color: t.canvas, backgroundColor: tint }]}>{value}</Text>
      ) : value ? (
        <Text style={[styles.rowCount, tabular, { color: t.secondary }]}>{value}</Text>
      ) : item.keys ? (
        <Keys keys={item.keys} />
      ) : null}
    </Pressable>
  );
}
function Keys({ keys }: { keys: string }) {
  const t = useTheme();
  return (
    <Text aria-hidden style={[styles.rowCount, { color: t.secondary }]}>
      {drawnKeys(keys, isApple())}
    </Text>
  );
}

/** Looks like a row, but does something here instead of opening a page. */
export function SidebarAction({
  label,
  icon,
  keys,
  onPress,
}: {
  label: string;
  icon: IconName;
  keys?: string;
  onPress: () => void;
}) {
  const t = useTheme();
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      onPress={onPress}
      style={({ pressed }) => [styles.row, pressed && { backgroundColor: withAlpha(t.ink, 0.08) }]}
    >
      <Icon name={icon} size={17} color={t.secondary} />
      <Text numberOfLines={1} style={[styles.rowLabel, { color: t.secondary }]}>
        {label}
      </Text>
      {keys && <Keys keys={keys} />}
    </Pressable>
  );
}

/** A titled group. With an `id` it folds away, and stays folded on this device. */
export function SidebarGroup({
  title,
  id,
  children,
}: PropsWithChildren<{ title: string; id?: string }>) {
  const t = useTheme();
  const [folded, toggle] = usePersistedFlag(`nohmi.sidebar-${id ?? "group"}-folded.v1`);
  const hidden = !!id && folded;
  const heading = <Text style={[styles.groupTitle, { color: t.secondary }]}>{title}</Text>;
  return (
    <View role="group" aria-label={title} style={styles.group}>
      {id ? (
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={title}
          accessibilityState={{ expanded: !hidden }}
          aria-expanded={!hidden}
          onPress={toggle}
          style={styles.groupHeader}
        >
          {heading}
          <Chevron direction={hidden ? "right" : "down"} size="text" />
        </Pressable>
      ) : (
        <View style={styles.groupHeader}>{heading}</View>
      )}
      {hidden ? null : children}
    </View>
  );
}

const styles = StyleSheet.create({
  card: { borderRadius: radius.menu, padding: 12 },
  wideCard: { minHeight: 52, flexDirection: "row", alignItems: "center", gap: 10 },
  halfCard: { flex: 1, minWidth: 0, minHeight: 60, justifyContent: "space-between", gap: 6 },
  cardTop: { flexDirection: "row", alignItems: "center", justifyContent: "space-between" },
  cardTitle: { flex: 1, fontSize: 16, fontWeight: "600" },
  cardLabel: { fontSize: 13, fontWeight: "600" },
  cardCount: { fontSize: 15, fontWeight: "600" },
  group: { gap: 1, marginTop: 8 },
  groupHeader: {
    minHeight: 30,
    paddingHorizontal: 10,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
  },
  foot: { gap: 1, paddingHorizontal: 8, paddingVertical: 12 },
  groupTitle: { fontSize: 12, fontWeight: "600" },
  row: {
    minHeight: 34,
    borderRadius: radius.control,
    paddingHorizontal: 10,
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
  },
  rowLabel: { flex: 1, fontSize: 14, fontWeight: "500" },
  rowCount: { fontSize: 13 },
  badge: {
    minWidth: 22,
    paddingHorizontal: 6,
    borderRadius: 11,
    overflow: "hidden",
    textAlign: "center",
    fontSize: 12,
    fontWeight: "600",
    lineHeight: 22,
  },
});
