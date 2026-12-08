import * as Haptics from "expo-haptics";
import { router, useLocalSearchParams, usePathname } from "expo-router";
import { type ComponentRef, useEffect, useRef, useState } from "react";
import {
  Animated,
  Keyboard,
  Platform,
  Pressable,
  StyleSheet,
  Text,
  TextInput,
  View,
} from "react-native";
import { toast } from "sonner-native";
import { useAuth } from "../features/auth/context";
import { searchWorkspaces } from "../features/search/data";
import { WorkspaceSearchResults } from "../features/search/results";
import { workspaceSettingsPath } from "../features/settings/navigation";
import { useTaskSearch } from "../features/tasks/data";
import { useStablePan } from "../navigation/use-stable-pan";
import { regionMotion, useWorkspaceMotion, workspaceOrder } from "../navigation/workspace-motion";
import { useTheme, workspaceColor, workspaces } from "../theme";
import { TourCard, TourRing, tourSteps, tourUsed, useAppTour } from "./app-tour";
import { GlassSurface } from "./glass-surface";
import { Icon, type IconName } from "./icons";
import { NohmiAvatar } from "./nohmi-mark";
import { WorkspacePicker } from "./workspace-picker";
import { WORKSPACE_ROW } from "./workspace-row";
import { useWorkspaceStatuses } from "./workspace-status";

const menuWorkspaces = workspaceOrder.flatMap((id) =>
  workspaces.filter((workspace) => workspace.id === id),
);
type Workspace = (typeof workspaces)[number];

/**
 * Shared workspace chrome. Tasks, Accounts and Mail search their live lists in place; every other
 * page searches the server: Today across all workspaces, a workspace page within its workspace.
 */
export function WorkspaceHeader({ chromeDark }: { chromeDark?: boolean } = {}) {
  const chromeInk = chromeDark === undefined ? undefined : chromeDark ? "#f8f8fc" : "#202024";
  const chromeSecondary = chromeDark === undefined ? undefined : chromeDark ? "#d0d6e8" : "#4f5360";
  const t = useTheme();
  const { state: auth, session } = useAuth();
  const [signingOut, setSigningOut] = useState(false);
  const logout = async () => {
    if (signingOut) return;
    setSigningOut(true);
    const id = toast.loading("Signing out…");
    try {
      await session.logout();
      toast.dismiss(id);
    } catch {
      toast.error("Couldn’t sign out. Check your connection and try again.", { id });
    } finally {
      setSigningOut(false);
    }
  };
  const motion = useWorkspaceMotion();
  const path = usePathname();
  const isFinanceAccounts = path === "/finances/accounts";
  const { accountSearch = "", mailSearch = "" } = useLocalSearchParams<{
    accountSearch?: string;
    mailSearch?: string;
  }>();
  const current =
    workspaces.find(
      (workspace) =>
        path === `/${workspace.id}` ||
        path.startsWith(`/${workspace.id}/`) ||
        (workspace.id === "finances" && path.startsWith("/finance-")),
    ) ?? workspaces[0];
  const isSettings = path === "/settings" || path.startsWith("/settings/");
  // Mail lists read this route param and search the server, so no results overlay applies.
  const isMail = !isSettings && current.id === "mail";
  const [open, setOpen] = useState(false);
  const [accountOpen, setAccountOpen] = useState(false);
  const [hovered, setHovered] = useState<string | null>(null);
  const [query, setQuery] = useState("");
  const taskSearch = useTaskSearch();
  const statuses = useWorkspaceStatuses(open);
  const tourStep = useAppTour();
  const tour = !isSettings && !open && !accountOpen ? tourStep : null;
  const touring = tour === null ? null : tourSteps[tour]?.target;
  // Using the control a step points at, any way at all, moves the tour on.
  useEffect(() => {
    if (open) tourUsed("switcher");
  }, [open]);
  useEffect(() => {
    if (accountOpen) tourUsed("account");
  }, [accountOpen]);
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
    taskSearch.setSearch("");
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
  const searchScope = searchWorkspaces.filter(
    (workspace) => current.id === "index" || workspace === current.id,
  );
  return (
    <View style={styles.layer}>
      {(open || accountOpen || (current.id !== "tasks" && !!query.trim())) && (
        <Pressable
          accessibilityLabel="Dismiss navigation menu or search"
          onPress={() => {
            close();
            setQuery("");
            Keyboard.dismiss();
          }}
          style={styles.dismiss}
        />
      )}
      <View style={styles.bar}>
        {/* Keep glass outside the menu ancestry so iOS cannot lift the whole search bar. */}
        <GlassSurface pointerEvents="none" colorScheme="auto" style={StyleSheet.absoluteFill} />
        {touring === "search" && <TourRing shape="bar" color={color(current)} />}
        <Animated.View
          style={[styles.barContents, motion && regionMotion(motion.workspaceProgress, 10)]}
        >
          <View {...pan.panHandlers}>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={`Switch workspace, ${isSettings ? "settings" : current.label}`}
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
              {touring === "switcher" && <TourRing color={color(current)} />}
              <Icon
                name={isSettings ? "settings" : current.icon}
                size={23}
                filled
                color={chromeInk ?? (isSettings ? t.secondary : color(current))}
              />
            </Pressable>
          </View>
          <TextInput
            value={
              isFinanceAccounts
                ? accountSearch
                : isMail
                  ? mailSearch
                  : current.id === "tasks"
                    ? taskSearch.search
                    : query
            }
            onChangeText={(value) => {
              close();
              if (isFinanceAccounts) router.setParams({ accountSearch: value });
              else if (isMail) router.setParams({ mailSearch: value });
              else if (current.id === "tasks") taskSearch.setSearch(value);
              else setQuery(value);
            }}
            onFocus={() => close()}
            accessibilityLabel={
              isFinanceAccounts
                ? "Search accounts"
                : `Search ${isSettings ? "settings" : current.label}`
            }
            placeholder={`Search ${isFinanceAccounts ? "accounts" : isSettings ? "settings" : current.label}`}
            placeholderTextColor={chromeSecondary ?? t.secondary}
            returnKeyType="search"
            maxLength={200}
            autoCorrect={false}
            clearButtonMode="while-editing"
            style={[styles.input, { color: chromeInk ?? t.ink }]}
          />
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
            {touring === "account" && <TourRing color={color(current)} />}
            <NohmiAvatar size={32} />
          </Pressable>
        </Animated.View>
      </View>
      {tour !== null && <TourCard index={tour} accent={color(current)} />}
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
                    { minHeight: WORKSPACE_ROW },
                    Platform.OS === "ios" && { height: WORKSPACE_ROW },
                    Platform.OS !== "ios" &&
                      (pressed ||
                        hovered === workspace.id ||
                        (!isSettings && current.id === workspace.id)) && {
                        backgroundColor: t.dark ? "#ffffff14" : "#00000008",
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
                        <Text style={[styles.label, { color: t.ink }]}>{workspace.label}</Text>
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
        <View style={[styles.menu, { left: undefined, right: 0, width: 276 }]}>
          <GlassSurface glassEffectStyle="regular" style={styles.material}>
            <View style={styles.identity}>
              <NohmiAvatar size={38} />
              <View style={{ flex: 1, minWidth: 0 }}>
                <Text numberOfLines={1} style={[styles.label, { color: t.ink }]}>
                  {auth.user?.displayName}
                </Text>
                <Text numberOfLines={1} style={{ color: t.secondary, fontSize: 12, marginTop: 2 }}>
                  {auth.user?.email}
                </Text>
              </View>
            </View>
            <AccountItem
              label="agent chat"
              icon="star"
              onPress={() => {
                close();
                router.navigate("/agent-chat");
              }}
            />
            {/* Settings and the two scopes beneath it read as one group between dividers. */}
            <View style={[styles.group, { borderColor: t.line }]}>
              <AccountItem
                label="settings"
                icon="settings"
                onPress={() => {
                  close();
                  router.navigate("/settings");
                }}
              />
              <AccountItem
                nested="middle"
                label={`${current.label} settings`}
                icon={current.icon}
                color={color(current)}
                onPress={() => {
                  close();
                  router.navigate(workspaceSettingsPath(current.id));
                }}
              />
              <AccountItem
                nested="last"
                label="agent settings"
                icon="agent"
                onPress={() => {
                  close();
                  router.navigate("/settings/agents");
                }}
              />
            </View>
            <AccountItem
              label="log out"
              icon="disconnected"
              muted
              disabled={signingOut}
              onPress={() => void logout()}
            />
          </GlassSurface>
        </View>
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
/**
 * One account menu row. Nested rows sit indented and a little smaller under the row above,
 * and a curved branch line runs from that row's icon to each of them.
 */
function AccountItem({
  label,
  icon,
  onPress,
  nested,
  muted = false,
  disabled = false,
  color,
}: {
  label: string;
  icon: IconName;
  onPress: () => void;
  nested?: "middle" | "last";
  muted?: boolean;
  disabled?: boolean;
  color?: string;
}) {
  const t = useTheme();
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityState={{ disabled }}
      disabled={disabled}
      onPress={onPress}
      style={({ pressed }) => [
        styles.option,
        nested && styles.nested,
        pressed && { backgroundColor: t.surface },
      ]}
    >
      {nested && (
        <>
          <View pointerEvents="none" style={[styles.branch, { borderColor: t.line }]} />
          {nested === "middle" && (
            <View pointerEvents="none" style={[styles.trunk, { borderColor: t.line }]} />
          )}
        </>
      )}
      <Icon name={icon} color={color ?? t.secondary} size={nested ? 18 : 21} />
      <Text
        style={[styles.label, nested && { fontSize: 15 }, { color: muted ? t.secondary : t.ink }]}
      >
        {label}
      </Text>
    </Pressable>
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
    borderWidth: StyleSheet.hairlineWidth,
    flexDirection: "row",
    alignItems: "center",
  },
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
  nested: { minHeight: 42, paddingLeft: 40, paddingVertical: 6 },
  // The branch starts under the parent row's icon center (x 20) and curves into the nested
  // row's middle; a middle row continues the trunk down to the next branch.
  branch: {
    position: "absolute",
    left: 20,
    top: -12,
    width: 14,
    height: 33,
    borderLeftWidth: 1.5,
    borderBottomWidth: 1.5,
    borderBottomLeftRadius: 10,
  },
  trunk: { position: "absolute", left: 20, top: -12, bottom: -1, borderLeftWidth: 1.5 },
  group: {
    borderTopWidth: StyleSheet.hairlineWidth,
    borderBottomWidth: StyleSheet.hairlineWidth,
    marginVertical: 4,
    paddingVertical: 4,
  },
  identity: { flexDirection: "row", alignItems: "center", gap: 12, padding: 12, paddingBottom: 10 },
});
