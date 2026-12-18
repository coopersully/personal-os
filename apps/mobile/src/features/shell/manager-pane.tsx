import { usePathname } from "expo-router";
import { createContext, type PropsWithChildren, useContext, useMemo, useState } from "react";
import {
  Pressable,
  StyleSheet,
  Text,
  useWindowDimensions,
  View,
  type ViewStyle,
} from "react-native";
import { Icon } from "../../components/icons";
import { useTheme } from "../../theme";
import { ManagerConversation } from "../manager/conversation";
import { ManagerPaneVisibility } from "../manager/pane-visibility";
import { floatingChatKey, useFloatingChat } from "./floating-chat";
import { macGlassBridge } from "./mac-window";
import { shellNavigate } from "./navigate";

/** The web shell's preference key, so the pane keeps its state across both hosts. */
export const managerPaneHiddenKey = "agent-chat-hidden";

function readFlag(key: string) {
  try {
    return window.localStorage.getItem(key) === "true";
  } catch {
    return false;
  }
}

function saveFlag(key: string, value: boolean) {
  try {
    window.localStorage.setItem(key, String(value));
  } catch {
    // A restricted browser keeps the in-memory state.
  }
}

/** Screens that are themselves the conversation: the docked pane would repeat them. */
export function managerPaneApplies(path: string) {
  return path !== "/agent-chat" && path !== "/messages" && !path.endsWith("/messages");
}

type PaneState = {
  hidden: boolean;
  toggle: () => void;
  /** Picture-in-picture inside the Mac window. Browsers always dock the pane. */
  floating: boolean;
  toggleFloating: () => void;
};
const PaneState = createContext<PaneState | null>(null);

/** The docked pane's state, for window commands outside the app bar toggle. */
export const useManagerPane = () => useContext(PaneState);

/**
 * The account's docked manager state. `ManagerPaneVisibility` tells Today the conversation is
 * open (Today then leaves its decision preview to the pane), as it did in the web shell.
 */
export function ManagerPaneProvider({ children }: PropsWithChildren) {
  const [hidden, setHidden] = useState(() => readFlag(managerPaneHiddenKey));
  const [detached, setDetached] = useState(() => readFlag(floatingChatKey));
  const [open, setOpen] = useState(false);
  const visibility = useMemo(() => ({ open, setOpen }), [open]);
  const floating = detached && macGlassBridge() !== undefined;
  const state = useMemo(
    () => ({
      hidden,
      toggle: () =>
        setHidden((current) => {
          saveFlag(managerPaneHiddenKey, !current);
          return !current;
        }),
      floating,
      toggleFloating: () =>
        setDetached((current) => {
          saveFlag(floatingChatKey, !current);
          return !current;
        }),
    }),
    [hidden, floating],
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
 * The manager conversation beside the routed screen. The frame mounts it beside, not inside, the
 * routed screen, so an unsent message and the scroll position stay while the user moves between
 * workspaces. Hiding, floating and docking restyle the same tree, so they keep the draft too.
 * `leading` is the width of the rail and sidebar, which a floating pane keeps clear of.
 */
export function ManagerPane({ leading = 0 }: { leading?: number }) {
  const t = useTheme();
  const pane = useContext(PaneState);
  const path = usePathname();
  const { width, height } = useWindowDimensions();
  const pip = useFloatingChat({ width, height, leading });
  if (!pane || !managerPaneApplies(path)) return null;
  const { floating, hidden } = pane;
  const mac = macGlassBridge() !== undefined;
  return (
    <View
      nativeID="agent-chat-pane"
      role="complementary"
      aria-label="Agent chat"
      aria-hidden={hidden || undefined}
      style={[
        floating
          ? [styles.floating, pip.style, { borderColor: t.line, backgroundColor: t.canvas }]
          : [styles.pane, { borderLeftColor: t.line, backgroundColor: t.canvas }],
        hidden && styles.hidden,
      ]}
    >
      <View style={styles.header}>
        <Icon name="star" size={17} color={t.ink} />
        <Text accessibilityRole="header" style={[styles.title, { color: t.ink }]}>
          {floating ? (
            <View
              role="button"
              aria-label="Move agent chat"
              tabIndex={0}
              {...({ title: "Drag to a corner or use arrow keys" } as object)}
              {...(pip.move as object)}
              style={[styles.move, cursor("grab")]}
            >
              <Text style={[styles.title, { color: t.ink }]}>Agent chat</Text>
            </View>
          ) : (
            "Agent chat"
          )}
        </Text>
        {mac ? (
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={floating ? "Dock agent chat" : "Float agent chat"}
            onPress={pane.toggleFloating}
            style={({ pressed }) => [styles.mode, pressed && { backgroundColor: t.pressed }]}
          >
            <Icon name={floating ? "dockChat" : "floatChat"} size={17} color={t.secondary} />
          </Pressable>
        ) : null}
      </View>
      <View style={styles.conversation}>
        <ManagerConversation embedded hidden={hidden} />
      </View>
      {floating ? (
        <View
          role="button"
          aria-label="Resize floating chat"
          tabIndex={0}
          {...({ title: "Drag or use arrow keys to resize" } as object)}
          {...(pip.resize as object)}
          style={[styles.resize, grip[pip.corner], cursor("nwse-resize")]}
        />
      ) : null}
    </View>
  );
}

// React Native types only the cursors native platforms share; the Mac window is a browser.
const cursor = (value: string) => ({ cursor: value }) as unknown as ViewStyle;

// The resize grip sits in the corner facing the middle of the window.
const grip = {
  "bottom-right": { top: 0, left: 0 },
  "bottom-left": { top: 0, right: 0 },
  "top-right": { bottom: 0, left: 0 },
  "top-left": { bottom: 0, right: 0 },
} as const;

const styles = StyleSheet.create({
  toggle: {
    width: 44,
    height: 44,
    borderRadius: 22,
    alignItems: "center",
    justifyContent: "center",
  },
  pane: { width: 340, borderLeftWidth: StyleSheet.hairlineWidth, minHeight: 0 },
  floating: {
    zIndex: 30,
    borderRadius: 24,
    borderWidth: StyleSheet.hairlineWidth,
    overflow: "hidden",
    boxShadow: "0 12px 40px rgba(0, 0, 0, 0.18)",
  },
  hidden: { display: "none" },
  header: {
    height: 56,
    paddingHorizontal: 16,
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
  },
  title: { flex: 1, fontSize: 14, fontWeight: "600" },
  move: { alignSelf: "flex-start" },
  mode: {
    width: 32,
    height: 32,
    borderRadius: 16,
    alignItems: "center",
    justifyContent: "center",
  },
  resize: { position: "absolute", width: 20, height: 20 },
  conversation: { flex: 1, minHeight: 0 },
});
