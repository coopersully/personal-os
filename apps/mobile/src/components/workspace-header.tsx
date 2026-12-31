import { usePathname } from "expo-router";
import { type ComponentRef, useEffect, useRef, useState } from "react";
import { Keyboard, Pressable, StyleSheet, TextInput, View } from "react-native";
import { NoteSearchResults } from "../features/notes/search-results";
import { searchWorkspaces } from "../features/search/data";
import { WorkspaceSearchResults } from "../features/search/results";
import { fillWindow } from "../features/shell/fill-window";
import { shellPageTitle } from "../features/shell/page-title";
import { useWorkspaceAccess } from "../navigation/access";
import { useWorkspaceMotion } from "../navigation/workspace-motion";
import { useTheme, workspaceColor } from "../theme";
import { useAccountMenu } from "./account-menu";
import { Chevron } from "./chevron";
import { useMenuWorkspaces, workspaceAt } from "./current-workspace";
import { Dropdown } from "./dropdown";
import { Icon } from "./icons";
import { NohmiAvatar } from "./nohmi-mark";
import { usePageSearch } from "./page-search";
import { useWorkspaceMenu } from "./workspace-menu";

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

const everything: CompactHeader = {
  searching: true,
  onSearching: () => {},
  searchButton: true,
  switcher: true,
  account: true,
};

/**
 * The browser's title row. Tasks, Accounts and Mail search their live lists in place; every other
 * page searches the server: Today across all workspaces, a workspace page within its workspace.
 * The iPhone has `WorkspaceBar`.
 */
export function WorkspaceHeader({ compact = everything }: { compact?: CompactHeader }) {
  const t = useTheme();
  const motion = useWorkspaceMotion();
  const path = usePathname();
  const access = useWorkspaceAccess();
  const menuWorkspaces = useMenuWorkspaces();
  const current = workspaceAt(path, menuWorkspaces);
  const isSettings = path === "/settings" || path.startsWith("/settings/");
  // Page identity, highlighted workspace and search destination are distinct on global pages.
  const globalPage = path === "/messages" || path === "/reviews";
  const globalIcon = path === "/messages" ? "agent" : "check";
  const search = usePageSearch(path, globalPage ? undefined : current, isSettings);
  const inPage = search.text !== undefined;
  const [switching, setSwitching] = useState(false);
  const [query, setQuery] = useState("");
  const place =
    path === "/memory"
      ? "memory"
      : path === "/settings/agents"
        ? "agents"
        : path === "/settings"
          ? "settings"
          : isSettings || globalPage
            ? null
            : current.id;
  const places = useWorkspaceMenu({
    current: place,
    open: switching,
    onWorkspace: (id) => motion?.switchWorkspace(id),
  });
  const accountMenu = useAccountMenu();
  // Screen instances remain mounted in native tabs; end a search when leaving one.
  // biome-ignore lint/correctness/useExhaustiveDependencies: only a move to another page ends its search.
  useEffect(() => {
    setQuery("");
    search.settle();
    search.clearTasks();
    // A search typed on another Mail page opens the inbox, where it goes on.
    compact.onSearching(path === "/mail" && !!search.text);
  }, [path]);
  const searchText = search.text ?? query;
  const changeSearch = (value: string) => {
    if (inPage) search.change(value);
    else setQuery(value);
  };
  const searchLabel = `Search ${search.noun}`;
  const searchScope = searchWorkspaces.filter(
    (workspace) =>
      access.includes(workspace) &&
      (globalPage || current.id === "index" || workspace === current.id),
  );
  const searchGroup = useRef<ComponentRef<typeof View>>(null);
  const refocusSearch = useRef(false);
  const endSearch = () => {
    // The field unmounts, so keyboard focus returns to the button that opened it.
    refocusSearch.current = true;
    if (searchText) changeSearch("");
    compact.onSearching(false);
  };
  // Escape closes the results from anywhere, including after Tab moved into them.
  const overlay = !!query.trim();
  // Focus leaving the whole search group, by its field or its close button, ends an empty search.
  const leaveSearch = ({ nativeEvent }: { nativeEvent: object }) => {
    const next = (nativeEvent as FocusEvent).relatedTarget as Node | null;
    const group = searchGroup.current as unknown as HTMLElement | null;
    search.settle();
    if (!searchText && !group?.contains?.(next)) compact.onSearching(false);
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
    <Dropdown
      label={`Switch workspace, ${isSettings ? "Settings" : globalPage ? shellPageTitle(path, false) : current.label}`}
      menuLabel="Go to"
      groups={places}
      onOpen={() => setSwitching(true)}
      onClosed={() => setSwitching(false)}
      style={styles.workspaceButton}
    >
      <Icon
        name={isSettings ? "settings" : globalPage ? globalIcon : current.icon}
        size={23}
        filled
        color={isSettings || globalPage ? t.secondary : workspaceColor(t, current.id)}
      />
      <Chevron direction="down" size="text" />
    </Dropdown>
  );
  const field = (
    <TextInput
      editable={search.editable}
      value={searchText}
      onChangeText={changeSearch}
      onFocus={() => {
        // Emptying a field that already held text must not take it away mid-edit.
        compact.onSearching(true);
      }}
      // The Mac Find command (Command-F) focuses this field by id on web.
      nativeID="nohmi-search"
      accessibilityLabel={searchLabel}
      placeholder={searchLabel}
      placeholderTextColor={t.secondary}
      returnKeyType="search"
      autoFocus={compact.searching}
      onKeyPress={({ nativeEvent }) => {
        if (nativeEvent.key === "Escape") endSearch();
      }}
      onBlur={leaveSearch}
      maxLength={200}
      maxFontSizeMultiplier={1.3}
      autoCorrect={false}
      clearButtonMode="while-editing"
      style={[styles.input, { color: t.ink }]}
    />
  );
  const account = (
    <Dropdown label="Account menu" groups={accountMenu} style={styles.accountButton}>
      <NohmiAvatar size={30} />
    </Dropdown>
  );
  const closeResults = () => {
    setQuery("");
    Keyboard.dismiss();
  };
  return (
    <View style={styles.layer}>
      {overlay && (
        <Pressable
          accessibilityLabel="Dismiss search"
          onPress={() => {
            endSearch();
            Keyboard.dismiss();
          }}
          style={fillWindow}
        />
      )}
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
      {!inPage &&
        overlay &&
        (!globalPage && current.id === "notes" ? (
          <NoteSearchResults query={query} onOpen={closeResults} />
        ) : (
          <WorkspaceSearchResults scope={searchScope} query={query} onOpen={closeResults} />
        ))}
    </View>
  );
}
const styles = StyleSheet.create({
  layer: { zIndex: 10, maxWidth: "100%" },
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
  compactClose: { width: 36, height: 36, alignItems: "center", justifyContent: "center" },
  compactButton: {
    width: 40,
    height: 40,
    borderRadius: 20,
    alignItems: "center",
    justifyContent: "center",
  },
  workspaceButton: {
    width: 50,
    height: 50,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
  },
  input: { flex: 1, minWidth: 0, fontSize: 14, height: 36, paddingVertical: 0 },
  accountButton: {
    width: 48,
    height: 50,
    alignItems: "center",
    justifyContent: "center",
    marginRight: 3,
  },
});
