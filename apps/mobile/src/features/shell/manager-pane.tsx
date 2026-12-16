import { usePathname } from "expo-router";
import { createContext, type PropsWithChildren, useContext, useMemo, useState } from "react";
import { Pressable, StyleSheet, Text, View } from "react-native";
import { Icon } from "../../components/icons";
import { useTheme } from "../../theme";
import { ManagerConversation } from "../manager/conversation";
import { ManagerPaneVisibility } from "../manager/pane-visibility";
import { shellNavigate } from "./navigate";

/** The web shell's preference key, so the pane keeps its state across both hosts. */
export const managerPaneHiddenKey = "agent-chat-hidden";

function readHidden() {
  try {
    return window.localStorage.getItem(managerPaneHiddenKey) === "true";
  } catch {
    return false;
  }
}

function saveHidden(hidden: boolean) {
  try {
    window.localStorage.setItem(managerPaneHiddenKey, String(hidden));
  } catch {
    // A restricted browser keeps the in-memory state.
  }
}

/** Screens that are themselves the conversation: the docked pane would repeat them. */
export function managerPaneApplies(path: string) {
  return path !== "/agent-chat" && path !== "/messages" && !path.endsWith("/messages");
}

const PaneState = createContext<{ hidden: boolean; toggle: () => void } | null>(null);

/** The docked pane's state, for window commands outside the app bar toggle. */
export const useManagerPane = () => useContext(PaneState);

/**
 * The account's docked manager state. `ManagerPaneVisibility` tells Today the conversation is
 * open (Today then leaves its decision preview to the pane), as it did in the web shell.
 */
export function ManagerPaneProvider({ children }: PropsWithChildren) {
  const [hidden, setHidden] = useState(readHidden);
  const [open, setOpen] = useState(false);
  const visibility = useMemo(() => ({ open, setOpen }), [open]);
  const state = useMemo(
    () => ({
      hidden,
      toggle: () =>
        setHidden((current) => {
          saveHidden(!current);
          return !current;
        }),
    }),
    [hidden],
  );
  return (
    <PaneState.Provider value={state}>
      <ManagerPaneVisibility.Provider value={visibility}>{children}</ManagerPaneVisibility.Provider>
    </PaneState.Provider>
  );
}

/**
 * The app bar's agent chat control. Wide, it shows or hides the docked pane; narrow, where the
 * pane does not fit, it opens the full conversation screen.
 */
export function ManagerPaneToggle({ docked }: { docked: boolean }) {
  const t = useTheme();
  const pane = useContext(PaneState);
  const path = usePathname();
  if (!pane || !managerPaneApplies(path)) return null;
  const expanded = docked && !pane.hidden;
  const label = expanded ? "Hide agent chat" : "Open agent chat";
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityState={docked ? { expanded } : {}}
      aria-expanded={docked ? expanded : undefined}
      aria-controls={expanded ? "agent-chat-pane" : undefined}
      onPress={() => (docked ? pane.toggle() : shellNavigate("/messages"))}
      style={({ pressed }) => [
        styles.toggle,
        (expanded || pressed) && { backgroundColor: t.pressed },
      ]}
    >
      <Icon name="comment" size={21} filled={expanded} color={expanded ? t.ink : t.secondary} />
    </Pressable>
  );
}

/**
 * The docked manager conversation. The frame mounts it beside, not inside, the routed screen, so
 * an unsent message and the scroll position stay while the user moves between workspaces.
 */
export function ManagerPane() {
  const t = useTheme();
  const pane = useContext(PaneState);
  const path = usePathname();
  if (!pane || pane.hidden || !managerPaneApplies(path)) return null;
  return (
    <View
      nativeID="agent-chat-pane"
      role="complementary"
      aria-label="Agent chat"
      style={[styles.pane, { borderLeftColor: t.line, backgroundColor: t.canvas }]}
    >
      <View style={styles.header}>
        <Icon name="star" size={17} color={t.ink} />
        <Text accessibilityRole="header" style={[styles.title, { color: t.ink }]}>
          Agent chat
        </Text>
      </View>
      <View style={styles.conversation}>
        <ManagerConversation embedded />
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  toggle: {
    width: 44,
    height: 44,
    borderRadius: 22,
    alignItems: "center",
    justifyContent: "center",
  },
  pane: { width: 340, borderLeftWidth: StyleSheet.hairlineWidth, minHeight: 0 },
  header: {
    height: 56,
    paddingHorizontal: 16,
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
  },
  title: { fontSize: 14, fontWeight: "600" },
  conversation: { flex: 1, minHeight: 0 },
});
