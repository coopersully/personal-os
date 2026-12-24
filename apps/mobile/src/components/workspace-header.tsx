import * as Haptics from "expo-haptics";
import { router, useLocalSearchParams, usePathname } from "expo-router";
import { type ComponentRef, Fragment, useEffect, useRef, useState } from "react";
import {
  Animated,
  Keyboard,
  Platform,
  Pressable,
  type StyleProp,
  StyleSheet,
  Text,
  TextInput,
  View,
  type ViewStyle,
} from "react-native";
import { useAuth } from "../features/auth/context";
import { useBrowserMailSearch } from "../features/mail/header-search";
import { usePrivateMailSearch } from "../features/mail/private-search";
import { searchWorkspaces } from "../features/search/data";
import { WorkspaceSearchResults } from "../features/search/results";
import { workspaceSettingsPath } from "../features/settings/navigation";
import { useTaskSearch } from "../features/tasks/data";
import { useWorkspaceAccess } from "../navigation/access";
import { useStablePan } from "../navigation/use-stable-pan";
import { regionMotion, useWorkspaceMotion, workspaceOrder } from "../navigation/workspace-motion";
import { useTheme, workspaceColor, workspaces } from "../theme";
import { actionToast, dismissToast } from "./action-toast";
import { GlassSurface } from "./glass-surface";
import { Icon } from "./icons";
import { NohmiAvatar } from "./nohmi-mark";
import { WorkspacePicker } from "./workspace-picker";
import { workspaceRow } from "./workspace-row";
import { useWorkspaceStatuses } from "./workspace-status";

const orderedWorkspaces = workspaceOrder.flatMap((id) =>
  workspaces.filter((workspace) => workspace.id === id),
);
type Workspace = (typeof workspaces)[number];

/** The workspace a location shows; the first one covers every location outside a workspace. */
function workspaceAt(path: string, available: readonly Workspace[]): Workspace {
  return (
    available.find(
      (workspace) =>
        path === `/${workspace.id}` ||
        path.startsWith(`/${workspace.id}/`) ||
        (workspace.id === "finances" && path.startsWith("/finance-")),
    ) ??
    available[0] ??
    workspaces[0]
  );
}

/** The workspaces this account can open, in the switcher's order. */
function useMenuWorkspaces() {
  const access = useWorkspaceAccess();
  return orderedWorkspaces.filter(({ id }) => access.includes(id));
}

/** The signed-in account with its settings and sign-out, shown under an account button. */
export function AccountMenuPanel({
  onClose,
  style,
}: {
  onClose: () => void;
  style: StyleProp<ViewStyle>;
}) {
  const t = useTheme();
  const { state: auth, session } = useAuth();
  const access = useWorkspaceAccess();
  const current = workspaceAt(usePathname(), useMenuWorkspaces());
  const [signingOut, setSigningOut] = useState(false);
  const logout = async () => {
    if (signingOut) return;
    setSigningOut(true);
    const id = actionToast("Signing out…").loading();
    try {
      await session.logout();
      dismissToast(id);
    } catch {
      actionToast("Couldn’t sign out. Check your connection and try again.").error({ id });
    } finally {
      setSigningOut(false);
    }
  };
  return (
    <View style={[styles.accountMenu, style]}>
      <GlassSurface glassEffectStyle="regular" style={styles.material}>
        <View style={{ padding: 14 }}>
          <Text maxFontSizeMultiplier={1.4} style={[styles.label, { color: t.ink }]}>
            {auth.user?.displayName}
          </Text>
          <Text
            maxFontSizeMultiplier={1.4}
            style={{ color: t.secondary, fontSize: 12, marginTop: 4 }}
          >
            {auth.user?.email}
          </Text>
        </View>
        {(
          [
            {
              label: "Agent chat",
              icon: "comment",
              path: access.full ? "/agent-chat" : "/finances/chat",
              divided: true,
            },
            { label: "Settings", icon: "settings", path: "/settings", divided: true },
            {
              label: "Workspace settings",
              icon: current.icon,
              path: workspaceSettingsPath(current.id),
              divided: false,
            },
            { label: "Agent settings", icon: "agent", path: "/settings/agents", divided: false },
          ] as const
        )
          .filter((item) => access.opens(item.path))
          .map((item) => (
            <Fragment key={item.label}>
              {item.divided && <View style={[styles.divider, { backgroundColor: t.line }]} />}
              <Pressable
                accessibilityRole="button"
                accessibilityLabel={item.label}
                onPress={() => {
                  onClose();
                  router.navigate(item.path);
                }}
                style={({ pressed }) => [styles.option, pressed && { backgroundColor: t.surface }]}
              >
                <Icon name={item.icon} color={t.secondary} size={21} />
                <Text maxFontSizeMultiplier={1.4} style={[styles.label, { color: t.ink }]}>
                  {item.label}
                </Text>
              </Pressable>
            </Fragment>
          ))}
        <View style={[styles.divider, { backgroundColor: t.line }]} />
        <Pressable
          disabled={signingOut}
          onPress={() => void logout()}
          accessibilityRole="button"
          accessibilityLabel="Log out"
          accessibilityState={{ disabled: signingOut }}
          style={styles.option}
        >
          <Icon name="logout" color={t.secondary} size={21} />
          <Text maxFontSizeMultiplier={1.4} style={[styles.label, { color: t.secondary }]}>
            Log out
          </Text>
        </Pressable>
      </GlassSurface>
    </View>
  );
}

/**
 * The browser shell's header: buttons in the page's title row instead of the iPhone search pill.
 * Search opens in place when asked for, and the frame owns that state so Find can open it.
 */
export type CompactHeader = {
  searching: boolean;
  onSearching: (searching: boolean) => void;
  /** The Mac title bar supplies Find, so the page leaves its own search button out. */
  searchButton: boolean;
  /** Narrow windows have no rail, so the header switches workspaces and opens the account. */
  switcher: boolean;
  account: boolean;
};

/**
 * Shared workspace chrome. Tasks, Accounts and Mail search their live lists in place; every other
 * page searches the server: Today across all workspaces, a workspace page within its workspace.
 */
export function WorkspaceHeader({
  chromeDark,
  compact,
}: {
  chromeDark?: boolean;
  compact?: CompactHeader;
} = {}) {
  const chromeInk = chromeDark === undefined ? undefined : chromeDark ? "#f8f8fc" : "#202024";
  const chromeSecondary = chromeDark === undefined ? undefined : chromeDark ? "#d0d6e8" : "#4f5360";
  const t = useTheme();
  const { state: auth, session } = useAuth();
  const motion = useWorkspaceMotion();
  const path = usePathname();
  const isFinanceAccounts = path === "/finances/accounts";
  const {
    accountSearch = "",
    mailSearch = "",
    q = "",
  } = useLocalSearchParams<{
    accountSearch?: string;
    q?: string;
    mailSearch?: string;
  }>();
  const access = useWorkspaceAccess();
  const menuWorkspaces = useMenuWorkspaces();
  const current = workspaceAt(path, menuWorkspaces);
  // The browser task list keeps its search in the address, so links and reloads restore it.
  const isTaskAddress = Platform.OS === "web" && (path === "/tasks" || path === "/reminders");
  const isSettings = path === "/settings" || path.startsWith("/settings/");
  // Mail lists resolve the same session-bound reference and search on the server.
  const isMail = !isSettings && current.id === "mail";
  const browserMail = useBrowserMailSearch();
  const epoch = session.epoch?.();
  const privateSearch = usePrivateMailSearch(
    isMail ? auth.user?.id : undefined,
    epoch,
    browserMail?.scope,
  );
  const mailRoute = browserMail?.route ?? mailSearch;
  const mailText = isMail ? privateSearch.read(mailRoute) : "";
  const [open, setOpen] = useState(false);
  const [accountOpen, setAccountOpen] = useState(false);
  const statuses = useWorkspaceStatuses(open);
  const [hovered, setHovered] = useState<string | null>(null);
  const [query, setQuery] = useState("");
  const taskSearch = useTaskSearch();
  const menu = useRef<ComponentRef<typeof View>>(null);
  const geometry = useRef({ x: 0, y: 0, width: 0, rows: [] as { y: number; height: number }[] });
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const holding = useRef(false);
  const candidate = useRef<Workspace | null>(null);
  const clearTimer = () => {
    if (timer.current) clearTimeout(timer.current);
    timer.current = null;
  };
  const close = () => {
    clearTimer();
    setOpen(false);
    setAccountOpen(false);
    setHovered(null);
    candidate.current = null;
  };
  useEffect(
    () => () => {
      if (timer.current) clearTimeout(timer.current);
    },
    [],
  );
  // Screen instances remain mounted in native tabs; dismiss transient state when leaving one.
  // biome-ignore lint/correctness/useExhaustiveDependencies: route changes dismiss transient header UI.
  useEffect(() => {
    close();
    holding.current = false;
    setQuery("");
    setTyped(undefined);
    taskSearch.setSearch("");
    compact?.onSearching(false);
  }, [path]);
  const color = (workspace: Workspace) => workspaceColor(t, workspace.id);
  const choose = (workspace: Workspace) => {
    close();
    setQuery("");
    Keyboard.dismiss();
    if (isSettings || workspace.id !== current.id) {
      // Haptics are enhancement-only: unavailable hardware must never block navigation.
      if (Platform.OS !== "web") void Haptics.selectionAsync().catch(() => {});
      motion?.switchWorkspace(workspace.id);
    }
  };
  const pickAt = (x: number, y: number) => {
    const rect = geometry.current;
    const index =
      x >= rect.x && x <= rect.x + rect.width
        ? rect.rows.findIndex((row) => y >= rect.y + row.y && y < rect.y + row.y + row.height)
        : -1;
    const next = index >= 0 ? menuWorkspaces[index] : null;
    if (next && next.id !== candidate.current?.id && Platform.OS !== "web") {
      void Haptics.selectionAsync().catch(() => {});
    }
    candidate.current = next;
    setHovered(candidate.current?.id ?? null);
  };
  const pan = useStablePan({
    onStartShouldSetPanResponderCapture: () => true,
    onPanResponderGrant: () => {
      // Only one hold timer may be pending; an earlier one left running could open the menu later.
      clearTimer();
      setAccountOpen(false);
      holding.current = false;
      candidate.current = null;
      timer.current = setTimeout(() => {
        holding.current = true;
        if (Platform.OS !== "web") void Haptics.selectionAsync().catch(() => {});
        setOpen(true);
        setQuery("");
        Keyboard.dismiss();
      }, 220);
    },
    onPanResponderMove: (_event, gesture) => {
      if (holding.current) pickAt(gesture.moveX, gesture.moveY);
      else if (Math.abs(gesture.dx) + Math.abs(gesture.dy) > 14) {
        clearTimer();
        holding.current = true;
        setOpen(true);
        setQuery("");
        Keyboard.dismiss();
      }
    },
    onPanResponderRelease: (event, gesture) => {
      clearTimer();
      if (holding.current) {
        pickAt(gesture.moveX || event.nativeEvent.pageX, gesture.moveY || event.nativeEvent.pageY);
        const selected = candidate.current;
        if (selected) choose(selected);
        else close();
      } else {
        Keyboard.dismiss();
        setQuery("");
        setOpen((value) => !value);
      }
      holding.current = false;
    },
    onPanResponderTerminate: () => {
      holding.current = false;
      close();
    },
    onPanResponderTerminationRequest: () => false,
  });
  const menuPan = useStablePan({
    onMoveShouldSetPanResponderCapture: () => true,
    onPanResponderGrant: (event) => pickAt(event.nativeEvent.pageX, event.nativeEvent.pageY),
    onPanResponderMove: (_event, gesture) => pickAt(gesture.moveX, gesture.moveY),
    onPanResponderRelease: (event, gesture) => {
      pickAt(gesture.moveX || event.nativeEvent.pageX, gesture.moveY || event.nativeEvent.pageY);
      if (candidate.current) choose(candidate.current);
      else close();
    },
    onPanResponderTerminate: close,
  });
  // The address settles after each keystroke, so the field shows what was typed until it does.
  const addressSearch = isFinanceAccounts ? accountSearch : isTaskAddress ? q : undefined;
  const [typed, setTyped] = useState<string>();
  useEffect(() => {
    setTyped((value) => (value === addressSearch ? undefined : value));
  }, [addressSearch]);
  const searchText =
    addressSearch !== undefined
      ? (typed ?? addressSearch)
      : isMail
        ? (mailText ?? "")
        : current.id === "tasks"
          ? taskSearch.search
          : query;
  const changeSearch = (value: string) => {
    close();
    if (addressSearch !== undefined) setTyped(value === addressSearch ? undefined : value);
    if (isFinanceAccounts) router.setParams({ accountSearch: value });
    else if (isMail) {
      const save = () => privateSearch.save(value, privateSearch.accounts(mailRoute));
      if (!browserMail) router.setParams({ mailSearch: save() });
      else
        browserMail.change(() => {
          if (session.epoch?.() !== epoch || privateSearch.read(mailRoute) === undefined)
            return undefined;
          return save();
        });
    } else if (isTaskAddress) router.setParams({ q: value || undefined });
    else if (current.id === "tasks") taskSearch.setSearch(value);
    else setQuery(value);
  };
  const searchLabel = `Search ${isFinanceAccounts ? "accounts" : isSettings ? "settings" : current.label}`;
  const searchScope = searchWorkspaces.filter(
    (workspace) =>
      access.includes(workspace) && (current.id === "index" || workspace === current.id),
  );
  const searchGroup = useRef<ComponentRef<typeof View>>(null);
  const refocusSearch = useRef(false);
  const endSearch = () => {
    // The field unmounts, so keyboard focus returns to the button that opened it.
    refocusSearch.current = true;
    if (searchText) changeSearch("");
    compact?.onSearching(false);
  };
  // Escape closes the results from anywhere, including after Tab moved into them.
  const overlay = !!compact && Platform.OS === "web" && !!query.trim();
  // Focus leaving the whole search group, by its field or its close button, ends an empty search.
  const leaveSearch = ({ nativeEvent }: { nativeEvent: object }) => {
    const next = (nativeEvent as FocusEvent).relatedTarget as Node | null;
    const group = searchGroup.current as unknown as HTMLElement | null;
    setTyped(undefined);
    if (!searchText && !group?.contains?.(next)) compact?.onSearching(false);
  };
  const dismissSearch = useRef(endSearch);
  dismissSearch.current = endSearch;
  useEffect(() => {
    if (!overlay) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") dismissSearch.current();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [overlay]);
  const switcher = (
    <View {...pan.panHandlers}>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={`Switch workspace, ${isSettings ? "Settings" : current.label}`}
        accessibilityHint="Tap for workspaces, or hold and slide to a workspace."
        accessibilityState={{ expanded: open }}
        onPress={() => {
          setAccountOpen(false);
          setOpen((value) => !value);
          setQuery("");
        }}
        onAccessibilityTap={() => {
          setAccountOpen(false);
          setOpen((value) => !value);
        }}
        style={styles.workspaceButton}
      >
        <Icon
          name={isSettings ? "settings" : current.icon}
          size={23}
          filled
          color={chromeInk ?? (isSettings ? t.secondary : color(current))}
        />
      </Pressable>
    </View>
  );
  const field = (
    <TextInput
      editable={!isMail || !browserMail || mailText !== undefined}
      value={searchText}
      onChangeText={changeSearch}
      onFocus={() => {
        close();
        // Emptying a field that already held text must not take it away mid-edit.
        compact?.onSearching(true);
      }}
      // The Mac Find command (Command-F) focuses this field by id on web.
      nativeID="nohmi-search"
      accessibilityLabel={searchLabel}
      placeholder={searchLabel}
      placeholderTextColor={chromeSecondary ?? t.secondary}
      returnKeyType="search"
      autoFocus={!!compact?.searching}
      {...(compact && {
        onKeyPress: ({ nativeEvent }: { nativeEvent: { key: string } }) => {
          if (nativeEvent.key === "Escape") endSearch();
        },
        onBlur: leaveSearch,
      })}
      maxLength={200}
      maxFontSizeMultiplier={1.3}
      autoCorrect={false}
      clearButtonMode="while-editing"
      style={[styles.input, compact && styles.compactInput, { color: chromeInk ?? t.ink }]}
    />
  );
  const account = (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel="Account menu"
      accessibilityState={{ expanded: accountOpen }}
      onPress={() => {
        close();
        setQuery("");
        Keyboard.dismiss();
        setAccountOpen(!accountOpen);
      }}
      style={styles.accountButton}
    >
      <NohmiAvatar size={30} />
    </Pressable>
  );
  return (
    <View style={[styles.layer, compact && styles.compactLayer]}>
      {(open || accountOpen || (current.id !== "tasks" && !!query.trim())) && (
        <Pressable
          accessibilityLabel="Dismiss navigation menu or search"
          onPress={() => {
            close();
            // Closing a menu leaves an active search alone; only its own results end it.
            if (overlay) endSearch();
            else setQuery("");
            Keyboard.dismiss();
          }}
          style={styles.dismiss}
        />
      )}
      {compact ? (
        <View style={styles.compactBar}>
          {compact.switcher ? switcher : null}
          <View style={styles.compactSpace} />
          {compact.searching || searchText ? (
            <View ref={searchGroup} style={[styles.compactField, { backgroundColor: t.surface }]}>
              <Icon name="search" size={17} color={t.secondary} />
              {field}
              <Pressable
                accessibilityRole="button"
                accessibilityLabel="Close search"
                onPress={endSearch}
                onBlur={leaveSearch}
                style={styles.compactClose}
              >
                <Icon name="cancel" size={15} color={t.secondary} />
              </Pressable>
            </View>
          ) : compact.searchButton && !isSettings ? (
            <Pressable
              ref={(button) => {
                if (!button || !refocusSearch.current) return;
                refocusSearch.current = false;
                button.focus();
              }}
              accessibilityRole="button"
              accessibilityLabel={searchLabel}
              onPress={() => {
                close();
                refocusSearch.current = false;
                compact.onSearching(true);
              }}
              style={({ pressed }) => [
                styles.compactButton,
                pressed && { backgroundColor: t.pressed },
              ]}
            >
              <Icon name="search" size={20} color={t.secondary} />
            </Pressable>
          ) : null}
          {compact.account ? account : null}
        </View>
      ) : (
        <View style={styles.bar}>
          {/* Keep glass outside the menu ancestry so iOS cannot lift the whole search bar. */}
          <GlassSurface
            pointerEvents="none"
            // The sky behind it decides, not the app's appearance: a day sky keeps light glass.
            colorScheme={chromeDark === undefined ? "auto" : chromeDark ? "dark" : "light"}
            onSky={Platform.OS !== "web" && chromeDark !== undefined && chromeDark !== t.dark}
            style={StyleSheet.absoluteFill}
          />
          <Animated.View
            style={[styles.barContents, motion && regionMotion(motion.workspaceProgress, 10)]}
          >
            {switcher}
            {field}
            {account}
          </Animated.View>
        </View>
      )}
      {open && (
        <View
          {...menuPan.panHandlers}
          ref={menu}
          onLayout={() =>
            menu.current?.measureInWindow((x, y, width) => {
              geometry.current = { ...geometry.current, x, y, width };
            })
          }
          style={styles.menu}
        >
          {Platform.OS === "ios" && (
            <View pointerEvents="none" style={StyleSheet.absoluteFill}>
              <WorkspacePicker
                selected={hovered ?? (isSettings ? null : current.id)}
                options={menuWorkspaces}
                statuses={statuses}
              />
            </View>
          )}
          <View style={Platform.OS === "ios" ? { padding: 6 } : undefined}>
            {Platform.OS !== "ios" && (
              <GlassSurface
                pointerEvents="none"
                style={[StyleSheet.absoluteFill, styles.material]}
              />
            )}
            <View style={Platform.OS === "ios" ? undefined : { padding: 6 }}>
              {menuWorkspaces.map((workspace, index) => (
                <Pressable
                  key={workspace.id}
                  accessibilityRole="button"
                  accessibilityLabel={`Open ${workspace.label}`}
                  accessibilityHint={statuses[workspace.id]}
                  accessibilityState={{ selected: !isSettings && current.id === workspace.id }}
                  onLayout={(event) => {
                    geometry.current.rows[index] = {
                      ...event.nativeEvent.layout,
                      y: event.nativeEvent.layout.y + (Platform.OS === "ios" ? 6 : 0),
                    };
                  }}
                  onPress={() => choose(workspace)}
                  onHoverIn={() => setHovered(workspace.id)}
                  onHoverOut={() => setHovered(null)}
                  style={({ pressed }) => [
                    styles.option,
                    Platform.OS === "ios" && { height: workspaceRow },
                    Platform.OS !== "ios" &&
                      (pressed ||
                        hovered === workspace.id ||
                        (!isSettings && current.id === workspace.id)) && {
                        backgroundColor: t.pressed,
                      },
                  ]}
                >
                  {Platform.OS !== "ios" && (
                    <>
                      <View style={[styles.mark, { backgroundColor: `${color(workspace)}18` }]}>
                        <Icon
                          name={workspace.icon}
                          filled={
                            hovered === workspace.id || (!isSettings && current.id === workspace.id)
                          }
                          color={
                            hovered === workspace.id || (!isSettings && current.id === workspace.id)
                              ? color(workspace)
                              : t.secondary
                          }
                          size={21}
                        />
                      </View>
                      <View style={{ flex: 1, gap: 1 }}>
                        <Text style={{ fontSize: 17, fontWeight: "500", color: t.ink }}>
                          {workspace.label}
                        </Text>
                        {!!statuses[workspace.id] && (
                          <Text numberOfLines={1} style={{ color: t.secondary, fontSize: 12 }}>
                            {statuses[workspace.id]}
                          </Text>
                        )}
                      </View>
                      {workspace.id === current.id && (
                        <Icon name="check" size={17} color={t.secondary} />
                      )}
                    </>
                  )}
                </Pressable>
              ))}
            </View>
          </View>
        </View>
      )}
      {accountOpen && (
        <AccountMenuPanel
          onClose={close}
          style={[styles.menu, compact && styles.compactMenu, { left: undefined, right: 0 }]}
        />
      )}
      {!isFinanceAccounts && !isMail && current.id !== "tasks" && !!query.trim() && (
        <WorkspaceSearchResults
          scope={searchScope}
          query={query}
          onOpen={() => {
            setQuery("");
            Keyboard.dismiss();
          }}
        />
      )}
    </View>
  );
}
const styles = StyleSheet.create({
  layer: {
    zIndex: 10,
    marginHorizontal: 20,
    marginBottom: 18,
    marginTop: 6,
    maxWidth: 580,
    width: "auto",
  },
  bar: {
    overflow: "hidden",
    height: 52,
    borderRadius: 26,
    flexDirection: "row",
    alignItems: "center",
  },
  compactLayer: { marginHorizontal: 0, marginTop: 0, marginBottom: 0, maxWidth: "100%" },
  compactBar: { height: 56, flexDirection: "row", alignItems: "center", gap: 4 },
  compactSpace: { flex: 1 },
  compactField: {
    flexShrink: 1,
    width: 280,
    height: 36,
    borderRadius: 18,
    paddingLeft: 12,
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
  },
  compactInput: { height: 36, fontSize: 14 },
  compactClose: { width: 36, height: 36, alignItems: "center", justifyContent: "center" },
  compactButton: {
    width: 40,
    height: 40,
    borderRadius: 20,
    alignItems: "center",
    justifyContent: "center",
  },
  compactMenu: { top: 52 },
  accountMenu: { width: 276 },
  divider: { height: StyleSheet.hairlineWidth, marginHorizontal: 14, marginVertical: 4 },
  barContents: { flex: 1, flexDirection: "row", alignItems: "center" },
  workspaceButton: {
    width: 50,
    height: 50,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
  },
  input: { flex: 1, minWidth: 0, fontSize: 16, height: 50, paddingVertical: 0 },
  accountButton: {
    width: 48,
    height: 50,
    alignItems: "center",
    justifyContent: "center",
    marginRight: 3,
  },
  dismiss: { position: "absolute", top: -100, left: -40, right: -40, height: 1800 },
  menu: {
    position: "absolute",
    top: 60,
    left: 0,
    width: 256,
    maxWidth: "100%",
    borderRadius: 24,
    boxShadow: "0px 12px 30px rgba(0,0,0,0.14)",
  },
  material: { borderRadius: 24, overflow: "hidden", padding: 6 },
  option: {
    minHeight: 52,
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
    paddingHorizontal: 10,
    paddingVertical: 8,
    borderRadius: 18,
  },
  mark: { width: 34, height: 34, borderRadius: 11, alignItems: "center", justifyContent: "center" },
  label: { fontSize: 17, fontWeight: "500", flex: 1 },
});
