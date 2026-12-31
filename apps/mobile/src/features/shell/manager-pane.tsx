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
import { chatVoices } from "../../components/chat/voice";
import { Icon } from "../../components/icons";
import { useWorkspaceAccess } from "../../navigation/access";
import { useTheme, workspaceColor } from "../../theme";
import { DockedConversation } from "../finances/conversation";
import { ManagerConversation } from "../manager/conversation";
import { ManagerPaneVisibility } from "../manager/pane-visibility";
import { floatingChatKey, useFloatingChat } from "./floating-chat";
import { leavePage } from "./leave-page";
import { macGlassBridge } from "./mac-window";
import { shellNavigate } from "./navigate";
import { readFlag, saveFlag } from "./persisted-flag";

/** The web shell's preference key, so the pane keeps its state across both hosts. */
export const managerPaneHiddenKey = "agent-chat-hidden";
/** Beside a page being written the chat waits to be asked for. Its choice is kept apart. */
const shownInNotesKey = "nohmi.agent-chat-in-notes.v1";

/** Screens that are themselves the conversation: the docked pane would repeat them. */
export function managerPaneApplies(path: string) {
  return (
    path !== "/agent-chat" &&
    path !== "/messages" &&
    !path.endsWith("/chat") &&
    !path.endsWith("/messages")
  );
}

/**
 * Each workspace has its own chat; every other page talks to nohmi. Your week is nohmi's own plan,
 * so it keeps nohmi beside it. The Finance assistant holds the Finances conversation itself, so nohmi stays beside it.
 */
const paneChannel = (path: string) =>
  path === "/mail" || path.startsWith("/mail/")
    ? ("mail" as const)
    : path === "/finances" ||
        // Transaction, account and proposal details open from the conversation; it stays beside them.
        path.startsWith("/finance-") ||
        (path.startsWith("/finances/") && !path.startsWith("/finances/assistant"))
      ? ("finances" as const)
      : path === "/tasks/plan"
        ? undefined
        : path === "/tasks" || /^\/(tasks\/|task-|reminders$)/.test(path)
          ? ("tasks" as const)
          : path === "/calendar" || /^\/(calendar\/|calendar-event)/.test(path)
            ? ("calendar" as const)
            : undefined;

const chatPage = (channel: ReturnType<typeof paneChannel>) =>
  channel ? (`/${channel}/chat` as const) : "/messages";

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
  const [inNotes, setInNotes] = useState(() => readFlag(shownInNotesKey));
  const notes = usePathname().startsWith("/notes");
  const [detached, setDetached] = useState(() => readFlag(floatingChatKey));
  const [open, setOpen] = useState(false);
  const visibility = useMemo(() => ({ open, setOpen }), [open]);
  const floating = detached && macGlassBridge() !== undefined;
  const state = useMemo(
    () => ({
      hidden: notes ? !inNotes : hidden,
      toggle: () =>
        (notes ? setInNotes : setHidden)((current) => {
          saveFlag(notes ? shownInNotesKey : managerPaneHiddenKey, !current);
          return !current;
        }),
      floating,
      toggleFloating: () =>
        setDetached((current) => {
          saveFlag(floatingChatKey, !current);
          return !current;
        }),
    }),
    [hidden, inNotes, notes, floating],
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
  const access = useWorkspaceAccess();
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
      onPress={() =>
        docked
          ? pane.toggle()
          : leavePage(() =>
              shellNavigate(access.full ? chatPage(paneChannel(path)) : "/finances/chat"),
            )
      }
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
 * The agent conversation beside the routed screen: the workspace's own, or nohmi's where
 * a page has none.
 * The frame mounts it beside, not inside, the routed screen, and each channel keeps its unsent
 * message in its own draft, so moving between workspaces loses neither. Hiding, floating and docking restyle the same tree, so they keep the draft too.
 * `leading` is the width of the rail and sidebar, which a floating pane keeps clear of.
 */
export function ManagerPane({ leading = 0 }: { leading?: number }) {
  const t = useTheme();
  const pane = useContext(PaneState);
  const path = usePathname();
  const { width, height } = useWindowDimensions();
  const access = useWorkspaceAccess();
  const pip = useFloatingChat({ width, height, leading });
  if (!pane || !managerPaneApplies(path)) return null;
  const { floating, hidden } = pane;
  const mac = macGlassBridge() !== undefined;
  // nohmi speaks for every workspace, so a limited account keeps the Finance channel everywhere.
  const channel = access.full ? paneChannel(path) : "finances";
  const name = chatVoices[channel ?? "coordinator"].name;
  return (
    <View
      nativeID="agent-chat-pane"
      role="complementary"
      aria-label="Agent chat"
      aria-hidden={hidden || undefined}
      style={[
        floating
          ? [styles.floating, pip.style, { backgroundColor: t.canvas }]
          : [styles.pane, { backgroundColor: t.canvas }],
        hidden && styles.hidden,
      ]}
    >
      <View style={styles.header}>
        <Icon
          name={channel ?? "agent"}
          size={18}
          filled
          color={channel ? workspaceColor(t, channel) : t.ink}
        />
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
              <Text style={[styles.title, { color: t.ink }]}>{name}</Text>
            </View>
          ) : (
            name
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
        {channel === "finances" ? (
          <View style={styles.finances}>
            <DockedConversation hidden={hidden} />
          </View>
        ) : (
          <ManagerConversation
            key={channel ?? "coordinator"}
            embedded
            hidden={hidden}
            workspace={channel}
          />
        )}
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
  finances: { flex: 1, minHeight: 0, paddingHorizontal: 12 },
  toggle: {
    width: 44,
    height: 44,
    borderRadius: 22,
    alignItems: "center",
    justifyContent: "center",
  },
  pane: { width: 340, minHeight: 0 },
  floating: {
    zIndex: 30,
    borderRadius: 24,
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
