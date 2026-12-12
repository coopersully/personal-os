import * as Haptics from "expo-haptics";
import { router, usePathname } from "expo-router";
import { type ComponentRef, type PropsWithChildren, useRef, useState } from "react";
import { Animated, Platform, Pressable, StyleSheet, Text, View } from "react-native";
import { SafeAreaInsetsContext, useSafeAreaInsets } from "react-native-safe-area-context";
import { useAssistantBadge } from "../features/finances/conversation-unread";
import { useMailUpkeep } from "../features/mail/data";
import { useStablePan } from "../navigation/use-stable-pan";
import { regionMotion, useWorkspaceMotion } from "../navigation/workspace-motion";
import { type WorkspacePageDefinition, workspacePages } from "../navigation/workspace-pages";
import { useTheme, workspaceColor } from "../theme";
import { Icon } from "./icons";
import { PageBarBackdrop } from "./page-bar-backdrop";

/** A count on a page's icon, with the words a screen reader says for it. */
type DockBadge = { value: string; label: string };

/** Height of the icon row; the page fade starts above it. */
const dockRowHeight = 52;
const fadeAbove = 56;

/** Space under the icons: the home indicator on iPhone, a small margin elsewhere. */
function dockBottomPadding(bottomInset: number) {
  return Platform.OS === "ios" ? bottomInset : Math.max(bottomInset, 8);
}

/** Whether the current workspace shows the dock, so pages can clear it. */
export function hasWorkspaceDock(path: string) {
  return Object.hasOwn(workspacePages, path.split("/")[1]);
}

/** Icons on the page itself: no material, border or capsule, only a fade of the page behind. */
export function WorkspaceDock() {
  const owner = usePathname().split("/")[1];
  if (owner === "mail") return <MailDock />;
  if (owner === "finances") return <FinanceDock />;
  return <Dock />;
}
function MailDock() {
  const hosts = useMailUpkeep();
  return <Dock hideDecisions={!hosts.data?.schedules.some((s) => s.state === "active")} />;
}
function FinanceDock() {
  const unread = useAssistantBadge();
  return <Dock badges={unread ? { assistant: unread } : undefined} />;
}
/** The native page content clears the row, but the dock itself uses the physical inset. */
export function DockInsets({ children, enabled = true }: PropsWithChildren<{ enabled?: boolean }>) {
  const insets = useSafeAreaInsets();
  const bottom = enabled ? dockRowHeight + dockBottomPadding(insets.bottom) : insets.bottom;
  return (
    <SafeAreaInsetsContext.Provider value={{ ...insets, bottom }}>
      {children}
    </SafeAreaInsetsContext.Provider>
  );
}

export function Dock({
  hideDecisions = false,
  badges,
  composeEnabled,
}: {
  hideDecisions?: boolean;
  composeEnabled?: boolean;
  badges?: Partial<Record<string, DockBadge>>;
}) {
  const theme = useTheme();
  const insets = useSafeAreaInsets();
  const path = usePathname();
  const owner = path.split("/")[1] as keyof typeof workspacePages;
  const destinations = hideDecisions
    ? workspacePages[owner]?.filter((p) => p.name !== "review")
    : workspacePages[owner];
  const pages: readonly WorkspacePageDefinition[] | undefined =
    composeEnabled === undefined || owner !== "mail"
      ? destinations
      : [...destinations, { name: "compose", label: "New message", icon: "add" }];
  const disabled = (name: string) => name === "compose" && !composeEnabled;
  const selected = path.split("/")[2] || "index";
  const motion = useWorkspaceMotion();
  const row = useRef<ComponentRef<typeof View>>(null);
  const bounds = useRef({ x: 0, y: 0, width: 0, height: 0 });
  const candidate = useRef<string | null>(null);
  const [dragged, setDragged] = useState<string | null>(null);
  const pick = (x: number, y: number) => {
    const rect = bounds.current;
    const index =
      rect.width > 0 &&
      x >= rect.x &&
      x <= rect.x + rect.width &&
      y >= rect.y - 20 &&
      y <= rect.y + rect.height + 20
        ? Math.min(
            (pages?.length ?? 1) - 1,
            Math.floor(((x - rect.x) / rect.width) * (pages?.length ?? 1)),
          )
        : -1;
    const name = pages?.[index]?.name;
    const next = name && !disabled(name) ? name : null;
    if (next && candidate.current !== next && Platform.OS !== "web")
      void Haptics.selectionAsync().catch(() => {});
    candidate.current = next;
    setDragged(next);
  };
  const pan = useStablePan({
    onMoveShouldSetPanResponderCapture: (_, gesture) => Math.abs(gesture.dx) > 5,
    onPanResponderGrant: (_, gesture) => pick(gesture.moveX, gesture.moveY),
    onPanResponderMove: (_, gesture) => pick(gesture.moveX, gesture.moveY),
    onPanResponderRelease: (_, gesture) => {
      pick(gesture.moveX, gesture.moveY);
      const target = candidate.current;
      setDragged(null);
      candidate.current = null;
      if (target && target !== selected)
        router.navigate(target === "index" ? `/${owner}` : `/${owner}/${target}`);
    },
    onPanResponderTerminate: () => {
      candidate.current = null;
      setDragged(null);
    },
  });
  const active = dragged ?? selected;
  if (!pages) return null;
  const bottom = dockBottomPadding(insets.bottom);
  // Never draw a blur over the pinned message field, even when taps pass through.
  const overlap = selected === "assistant" || selected === "chat" ? 0 : fadeAbove;
  return (
    <View
      pointerEvents="box-none"
      style={[
        Platform.OS === "web"
          ? { marginTop: -overlap, justifyContent: "flex-end", flexShrink: 0 }
          : styles.slot,
        { height: dockRowHeight + bottom + overlap },
      ]}
    >
      <PageBarBackdrop color={theme.canvas} dark={theme.dark} />
      <Animated.View
        ref={row}
        {...pan.panHandlers}
        onLayout={() =>
          row.current?.measureInWindow((x, y, width, height) => {
            bounds.current = { x, y, width, height };
          })
        }
        accessibilityRole="tablist"
        style={[
          styles.items,
          { marginBottom: bottom },
          motion && regionMotion(motion.workspaceProgress, 12),
        ]}
      >
        {pages.map((page) => {
          const badge = badges?.[page.name];
          const on = active === page.name;
          return (
            <Pressable
              key={page.name}
              disabled={disabled(page.name)}
              accessibilityRole="tab"
              accessibilityLabel={badge ? `${page.label}, ${badge.label}` : page.label}
              accessibilityState={{
                disabled: disabled(page.name),
                selected: selected === page.name,
              }}
              aria-selected={selected === page.name}
              onPress={() =>
                router.navigate(page.name === "index" ? `/${owner}` : `/${owner}/${page.name}`)
              }
              style={({ pressed }) => [
                styles.item,
                disabled(page.name) && { opacity: 0.4 },
                pressed && { opacity: 0.6 },
              ]}
            >
              <View>
                <Icon
                  name={page.icon}
                  size={25}
                  filled={on}
                  color={on ? workspaceColor(theme, owner) : theme.secondary}
                />
                {badge && (
                  <View
                    style={[styles.badge, { backgroundColor: workspaceColor(theme, owner) }]}
                    importantForAccessibility="no-hide-descendants"
                    accessibilityElementsHidden
                  >
                    <Text style={[styles.badgeText, { color: theme.white }]}>{badge.value}</Text>
                  </View>
                )}
              </View>
            </Pressable>
          );
        })}
      </Animated.View>
    </View>
  );
}
const styles = StyleSheet.create({
  slot: { position: "absolute", left: 0, right: 0, bottom: 0, justifyContent: "flex-end" },
  items: { height: dockRowHeight, flexDirection: "row", marginHorizontal: 20 },
  item: { flex: 1, alignItems: "center", justifyContent: "center" },
  badge: {
    position: "absolute",
    top: -6,
    left: 15,
    minWidth: 18,
    height: 18,
    borderRadius: 9,
    paddingHorizontal: 5,
    alignItems: "center",
    justifyContent: "center",
  },
  badgeText: { fontSize: 11, fontWeight: "600", fontVariant: ["tabular-nums"] },
});
