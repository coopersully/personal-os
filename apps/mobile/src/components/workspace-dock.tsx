import * as Haptics from "expo-haptics";
import { type Href, router, usePathname } from "expo-router";
import { type ComponentRef, type PropsWithChildren, useRef, useState } from "react";
import { Platform, Pressable, StyleSheet, Text, View } from "react-native";
import { SafeAreaInsetsContext, useSafeAreaInsets } from "react-native-safe-area-context";
import { useMailDecisionCount } from "../features/decisions/mail-asking";
import { useAssistantBadge } from "../features/finances/conversation-unread";
import { leavePage } from "../features/shell/leave-page";
import { dispatch } from "../navigation/dispatch";
import { useHeldPath } from "../navigation/held-path";
import { useStablePan } from "../navigation/use-stable-pan";
import {
  selectedPage,
  type WorkspacePageDefinition,
  workspacePages,
} from "../navigation/workspace-pages";
import { useTheme, workspaceColor } from "../theme";
import { Icon } from "./icons";
import { PageBarBackdrop } from "./page-bar-backdrop";
import { roundButtonTone } from "./round-button";
import {
  dockBottomPadding,
  dockOverlap,
  dockRowHeight,
  hasWorkspaceDock,
  nativePageClearance,
  WorkspaceClearance,
} from "./workspace-clearance";

/** A count on a page's icon, with the words a screen reader says for it. */
type DockBadge = { value: string; label: string };

/** Icons with their names, on the page itself: no material, border or capsule, only a fade of the page behind. */
export function WorkspaceDock() {
  const owner = usePathname().split("/")[1];
  if (owner === "mail") return <MailDock />;
  if (owner === "finances") return <FinanceDock />;
  return <Dock />;
}
function MailDock() {
  const { agent, count } = useMailDecisionCount();
  return <Dock agentPages={agent.active} asking={agent.active || count > 0} />;
}
function FinanceDock() {
  const unread = useAssistantBadge();
  if (Platform.OS !== "ios") return <Dock badges={unread ? { assistant: unread } : undefined} />;
  return (
    <Dock
      ask={{
        label: unread ? `Ask about your finances, ${unread.label}` : "Ask about your finances",
        badge: unread?.value,
        onPress: () => router.navigate("/finances/assistant"),
      }}
    />
  );
}
/** The native page content clears the row, but the dock itself uses the physical inset. */
export function DockInsets({ children, enabled = true }: PropsWithChildren<{ enabled?: boolean }>) {
  const insets = useSafeAreaInsets();
  // A record opened above a page leaves the page its room.
  const path = useHeldPath();
  const bottom = enabled ? dockRowHeight + dockBottomPadding(insets.bottom) : insets.bottom;
  return (
    <SafeAreaInsetsContext.Provider value={{ ...insets, bottom }}>
      <WorkspaceClearance.Provider value={enabled ? nativePageClearance(path, bottom) : 0}>
        {children}
      </WorkspaceClearance.Provider>
    </SafeAreaInsetsContext.Provider>
  );
}

export function Dock({
  agentPages = true,
  asking = agentPages,
  badges,
  ask,
}: {
  agentPages?: boolean;
  /** Something waits for a yes or no, which needs no agent. */
  asking?: boolean;
  /** The round chat button at the end of the row. */
  ask?: { label: string; badge: string | undefined; onPress: () => void };
  badges?: Partial<Record<string, DockBadge>>;
}) {
  const theme = useTheme();
  const insets = useSafeAreaInsets();
  const path = usePathname();
  const owner = path.split("/")[1] as keyof typeof workspacePages;
  const selected = selectedPage(path);
  // Mail's Chat needs an agent, so it arrives with one. So does Decisions, or with a new sender.
  // Decisions stays while it is open, so answering the last one leaves a way back to the Inbox.
  const destinations = agentPages
    ? workspacePages[owner]
    : workspacePages[owner]?.filter(
        (p) => p.name !== "chat" && (asking || p.name !== "review" || selected === "review"),
      );
  const pages = (destinations as readonly WorkspacePageDefinition[] | undefined)?.filter(
    (page) => (Platform.OS !== "ios" || !page.apart) && (Platform.OS !== "web" || !page.phone),
  );
  const open = (page: string) =>
    leavePage(() => {
      const href = page === "index" ? `/${owner}` : `/${owner}/${page}`;
      // A page's browser address can differ, as Decisions' does.
      router.navigate((Platform.OS === "web" ? dispatch(href).href : href) as Href);
    });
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
    const next = name ?? null;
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
      if (target && target !== (path.split("/")[2] || "index")) open(target);
    },
    onPanResponderTerminate: () => {
      candidate.current = null;
      setDragged(null);
    },
  });
  const active = dragged ?? selected;
  // One page needs no bar to move between pages.
  if (!pages || pages.length < 2 || !hasWorkspaceDock(path)) return null;
  const bottom = dockBottomPadding(insets.bottom);
  const overlap = dockOverlap(path);
  const round = roundButtonTone(theme, "index");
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
      <PageBarBackdrop color={theme.canvas} dark={theme.dark} overlap={overlap} />
      <View style={[styles.row, { marginBottom: bottom }]}>
        <View
          ref={row}
          {...pan.panHandlers}
          onLayout={() =>
            row.current?.measureInWindow((x, y, width, height) => {
              bounds.current = { x, y, width, height };
            })
          }
          accessibilityRole="tablist"
          style={styles.items}
        >
          {pages.map((page) => {
            const badge = badges?.[page.name];
            const on = active === page.name;
            return (
              <Pressable
                key={page.name}
                accessibilityRole="tab"
                accessibilityLabel={badge ? `${page.label}, ${badge.label}` : page.label}
                accessibilityState={{ selected: selected === page.name }}
                aria-selected={selected === page.name}
                onPress={() =>
                  // Tapping Inbox on the Inbox goes back to the whole of it.
                  owner === "mail" && page.name === "index" && selected === "index"
                    ? router.navigate({ pathname: "/mail", params: { mailView: "all" } })
                    : open(page.name)
                }
                style={({ pressed }) => [styles.item, pressed && { opacity: 0.6 }]}
              >
                <View>
                  <Icon
                    name={page.icon}
                    size={24}
                    filled={on}
                    color={on ? workspaceColor(theme, owner) : theme.secondary}
                  />
                  {badge && (
                    <View
                      style={[styles.badge, { backgroundColor: theme[owner] }]}
                      importantForAccessibility="no-hide-descendants"
                      accessibilityElementsHidden
                    >
                      <Text
                        maxFontSizeMultiplier={1.2}
                        style={[styles.badgeText, { color: theme.white }]}
                      >
                        {badge.value}
                      </Text>
                    </View>
                  )}
                </View>
                <Text
                  numberOfLines={1}
                  maxFontSizeMultiplier={1.3}
                  adjustsFontSizeToFit
                  minimumFontScale={0.8}
                  importantForAccessibility="no"
                  style={[
                    styles.label,
                    on && { fontWeight: "600" },
                    { color: on ? workspaceColor(theme, owner) : theme.secondary },
                  ]}
                >
                  {page.label}
                </Text>
              </Pressable>
            );
          })}
        </View>
        {ask && (
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={ask.label}
            accessibilityHint="Opens the Finances conversation"
            onPress={ask.onPress}
            style={({ pressed }) => [
              styles.ask,
              { backgroundColor: round.fill, opacity: pressed ? 0.8 : 1 },
            ]}
          >
            <Icon name="comment" size={24} color={round.ink} />
            {!!ask.badge && (
              <View
                pointerEvents="none"
                style={[styles.badge, styles.askBadge, { backgroundColor: theme.finances }]}
              >
                <Text
                  numberOfLines={1}
                  maxFontSizeMultiplier={1.2}
                  style={[styles.badgeText, { color: theme.white }]}
                >
                  {ask.badge}
                </Text>
              </View>
            )}
          </Pressable>
        )}
      </View>
    </View>
  );
}
const styles = StyleSheet.create({
  slot: { position: "absolute", left: 0, right: 0, bottom: 0, justifyContent: "flex-end" },
  row: { height: dockRowHeight, flexDirection: "row", alignItems: "center", marginHorizontal: 10 },
  items: { flex: 1, height: dockRowHeight, flexDirection: "row" },
  ask: {
    width: 54,
    height: 54,
    borderRadius: 27,
    marginHorizontal: 6,
    alignItems: "center",
    justifyContent: "center",
  },
  askBadge: { top: -2, left: undefined, right: -2 },
  item: { flex: 1, alignItems: "center", justifyContent: "center", gap: 3 },
  label: { fontSize: 11, fontWeight: "500" },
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
