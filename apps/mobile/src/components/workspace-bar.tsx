import * as Haptics from "expo-haptics";
import { type Href, router, useIsFocused, usePathname, useSegments } from "expo-router";
import { type ComponentRef, useEffect, useRef, useState } from "react";
import {
  AccessibilityInfo,
  Keyboard,
  Pressable,
  StyleSheet,
  Text,
  TextInput,
  useWindowDimensions,
  View,
} from "react-native";
import { workspaceSettingsPath } from "../features/settings/navigation";
import { useWorkspaceAccess } from "../navigation/access";
import { inOwnApp } from "../navigation/app-words";
import { leaveTo } from "../navigation/leave-to";
import { useStablePan } from "../navigation/use-stable-pan";
import { workspaceApp } from "../navigation/workspace-app";
import { useWorkspaceMotion } from "../navigation/workspace-motion";
import { useTheme } from "../theme";
import { Chevron } from "./chevron";
import { useMenuWorkspaces, type Workspace, workspaceAt } from "./current-workspace";
import {
  type Anchor,
  controlAnchor,
  type DropdownItem,
  DropdownMenu,
  dropdownDetailWidth,
} from "./dropdown";
import {
  HeaderCircle,
  type HeaderSky,
  headerSize,
  headerStyles,
  headerTone,
} from "./header-circle";
import {
  type HeaderTrailing,
  takeHeaderRequest,
  useHeaderPage,
  workspaceHref,
} from "./header-page";
import { type HeaderPlace, headerPlaces } from "./header-places";
import { Icon } from "./icons";
import { openNohmi } from "./open-nohmi";
import { usePageSearch } from "./page-search";
import type { RowAction } from "./row-action-button";
import { RowActions } from "./row-actions";
import { useLogout } from "./use-logout";
import { useWorkspaceMenu } from "./workspace-menu";
import { type ItemPlace, WorkspacePicker } from "./workspace-picker";

const askFinances = inOwnApp("finances", "Ask your agent", "Ask Finances");
/** Pages inside a workspace that are opened from another one, so they go back instead. */
const detailPages: Readonly<Record<string, { title: string; parent: Href }>> = {
  "/tasks/habits": { title: "Habits", parent: "/tasks/views" },
  "/tasks/goals": { title: "Goals", parent: "/tasks/views" },
  "/finances/assistant": { title: askFinances, parent: "/finances" },
  "/finances/chat": { title: askFinances, parent: "/finances" },
};

/** The chat "…" opens: the workspace's own, or nohmi's where there is none (Today and Notes). */
const workspaceChat = (id: Workspace["id"]) =>
  id === "finances"
    ? "/finances/assistant?view=Conversation"
    : id === "mail" || id === "tasks" || id === "calendar"
      ? `/${id}/chat`
      : "/agent-chat";

/**
 * The iPhone header: where you are, search and "…". The name opens the menu of workspaces;
 * holding it and sliding jumps straight to one. A page adds to it with `useWorkspaceHeader`.
 *
 * An app that is one workspace has nowhere to switch to: its own pages show no name, which the
 * Home Screen already gives, and every other place has Back.
 */
export function WorkspaceBar({ sky, place }: { sky: HeaderSky; place?: HeaderPlace }) {
  const t = useTheme();
  const tone = headerTone(t, sky);
  const motion = useWorkspaceMotion();
  const access = useWorkspaceAccess();
  const page = useHeaderPage();
  const menuWorkspaces = useMenuWorkspaces();
  const live = usePathname();
  const inWorkspace = useSegments()[0] === "(workspaces)";
  const focused = useIsFocused();
  const active = place ? focused : inWorkspace;
  // A page or sheet above this one has its own path; the header keeps naming the page it is on.
  const held = useRef(place ? headerPlaces[place].path : live);
  if (!place && inWorkspace) held.current = live;
  const path = held.current;
  const current = workspaceAt(
    workspaceApp && path === "/" ? `/${workspaceApp}` : path,
    menuWorkspaces,
  );
  const search = usePageSearch(path, current, !!place);
  const searchLabel =
    search.noun === current.label
      ? inOwnApp(current.id, "Search", `Search ${search.noun}`)
      : `Search ${search.noun}`;
  const filtering = !place && !!search.text;
  // Emptying the field must not take it away while the person is still in it.
  const [editing, setEditing] = useState(false);

  // biome-ignore lint/correctness/useExhaustiveDependencies: only a move to another page ends its search.
  useEffect(() => {
    setEditing(false);
    search.settle();
    search.clearTasks();
  }, [path]);
  // biome-ignore lint/correctness/useExhaustiveDependencies: a request waits for this header to be in front again.
  useEffect(() => {
    const request = active ? takeHeaderRequest() : null;
    if (!request) return;
    search.change(request.filter);
  }, [active, live]);

  const { logout, signingOut } = useLogout();
  const chat = access.full
    ? place
      ? "/agent-chat"
      : workspaceChat(current.id)
    : "/finances/assistant?view=Conversation";
  const settings =
    place || current.id === "index" ? "/settings" : workspaceSettingsPath(current.id);
  const usual = [
    ...(access.opens(chat)
      ? [
          {
            id: "header-chat",
            label: "Agent chat",
            short: "Chat",
            icon: "comment" as const,
            onPress: () => router.push(chat as Href),
          },
        ]
      : []),
    {
      id: "header-settings",
      label:
        settings === "/settings"
          ? "Settings"
          : inOwnApp(current.id, "Settings", `${current.label} settings`),
      icon: "settings" as const,
      onPress: () => router.push(settings as Href),
    },
    ...(workspaceApp
      ? // Signing out is nohmi's too: it ends the sign-in for every app and clears the widgets.
        [
          {
            id: "header-nohmi",
            label: "Open nohmi",
            icon: "home" as const,
            onPress: () => void openNohmi(),
          },
        ]
      : [
          {
            id: "header-logout",
            label: "Sign out",
            icon: "logout" as const,
            destructive: true,
            disabled: signingOut,
            onPress: () => void logout(),
          },
        ]),
  ];
  const parent = place ? undefined : detailPages[path];
  const inside = page?.detail ?? parent;
  const name = place ? headerPlaces[place].label : current.label;
  const visiting = !!workspaceApp && (!!place || current.id !== workspaceApp);
  const detail = inside ?? (visiting ? { title: name } : undefined);
  // A detail page's menu is about that one thing, so its own rows stand alone.
  const actions = inside && page?.menu ? page.menu : [...(page?.menu ?? []), ...usual];
  return (
    <View style={styles.bar}>
      {detail ? (
        <DetailItems
          tone={tone}
          title={detail.title}
          menu={actions}
          trailing={page?.detail?.trailing}
          onBack={page?.detail?.onBack ?? (() => leaveTo(parent?.parent ?? "/"))}
        />
      ) : filtering || editing ? (
        <View style={[styles.field, { backgroundColor: tone.fill }]}>
          <Icon name="search" size={18} color={tone.ink} />
          <TextInput
            value={search.text ?? ""}
            onChangeText={search.change}
            onFocus={() => setEditing(true)}
            onBlur={() => setEditing(false)}
            editable={search.editable}
            accessibilityLabel={searchLabel}
            placeholder={searchLabel}
            placeholderTextColor={tone.ink}
            returnKeyType="search"
            maxLength={200}
            maxFontSizeMultiplier={1.3}
            autoCorrect={false}
            style={[styles.input, { color: tone.ink }]}
          />
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Clear search"
            onPress={() => {
              Keyboard.dismiss();
              setEditing(false);
              search.change("");
            }}
            style={headerStyles.circle}
          >
            <Icon name="cancel" size={18} color={tone.ink} />
          </Pressable>
        </View>
      ) : (
        <>
          {!workspaceApp && (
            <PlacePill
              tone={tone}
              label={name}
              icon={place ? headerPlaces[place].icon : current.icon}
              current={place ?? current.id}
              onPick={(id) =>
                motion ? motion.switchWorkspace(id) : router.dismissTo(workspaceHref(id))
              }
            />
          )}
          <View style={styles.space} />
          <HeaderCircle
            icon="search"
            label="Search"
            tone={tone}
            onPress={() =>
              router.push(
                search.text === undefined || place
                  ? "/search"
                  : { pathname: "/search", params: { page: search.noun } },
              )
            }
          />
        </>
      )}
      {detail ? null : page?.close ? (
        <HeaderCircle
          icon="cancel"
          label={page.close.label}
          tone={tone}
          onPress={page.close.onPress}
        />
      ) : (
        <MoreCircle tone={tone} actions={actions} />
      )}
    </View>
  );
}

type Tone = ReturnType<typeof headerTone>;

/** The round "…" with a page's actions, or one action's own icon. */
export function MoreCircle({
  tone,
  label = "More",
  actions,
}: {
  tone: Tone;
  label?: string;
  actions: readonly RowAction[];
}) {
  return (
    <View style={[headerStyles.circle, { backgroundColor: tone.fill }]}>
      <RowActions placement="header" label={label} color={tone.ink} actions={actions} />
    </View>
  );
}

export type DetailBarProps = {
  title: string;
  onBack: () => void;
  menu?: readonly RowAction[];
  /** Takes the place of "…". */
  trailing?: HeaderTrailing;
};
function DetailItems({
  tone,
  title,
  onBack,
  menu = [],
  trailing,
}: DetailBarProps & { tone: Tone }) {
  return (
    <>
      <HeaderCircle icon="chevron" back label="Back" tone={tone} onPress={onBack} />
      <Text
        accessibilityRole="header"
        numberOfLines={1}
        maxFontSizeMultiplier={1.3}
        style={[styles.title, { color: tone.ink }]}
      >
        {title}
      </Text>
      {(typeof trailing === "function" ? trailing(tone) : trailing) ??
        (menu.length ? (
          <MoreCircle tone={tone} actions={menu} />
        ) : (
          // Keeps the title in the middle.
          <View style={{ width: headerSize }} />
        ))}
    </>
  );
}

/** The same header on a page above the workspaces: Back, its title and "…". */
export function DetailBar({ sky, ...props }: DetailBarProps & { sky: HeaderSky }) {
  return (
    <View style={styles.bar}>
      <DetailItems tone={headerTone(useTheme(), sky)} {...props} />
    </View>
  );
}

/** The workspace's name. A tap opens the menu of places; holding shows it to slide over. */
function PlacePill({
  label,
  icon,
  tone,
  current,
  onPick,
}: {
  label: string;
  icon: Workspace["icon"] | (typeof headerPlaces)[HeaderPlace]["icon"];
  tone: { ink: string; fill: string };
  current: string;
  onPick: (id: string) => void;
}) {
  const [open, setOpen] = useState(false);
  const [hovered, setHovered] = useState<string | null>(null);
  const [anchor, setAnchor] = useState<Anchor | null>(null);
  const { width: windowWidth } = useWindowDimensions();
  const groups = useWorkspaceMenu({
    current,
    open: open || anchor !== null,
    onWorkspace: onPick,
  });
  const pill = useRef<ComponentRef<typeof View>>(null);
  const places = useRef(new Map<string, ItemPlace>());
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const holding = useRef(false);
  const candidate = useRef<DropdownItem | null>(null);
  // Haptics are enhancement-only: unavailable hardware must never block navigation.
  const tick = () => void Haptics.selectionAsync().catch(() => {});
  const clearTimer = () => {
    if (timer.current) clearTimeout(timer.current);
    timer.current = null;
  };
  useEffect(
    () => () => {
      if (timer.current) clearTimeout(timer.current);
    },
    [],
  );
  const showMenu = () => {
    Keyboard.dismiss();
    controlAnchor(pill.current, undefined, setAnchor);
  };
  const hold = () => {
    clearTimer();
    holding.current = true;
    tick();
    Keyboard.dismiss();
    setOpen(true);
  };
  const close = () => {
    clearTimer();
    holding.current = false;
    candidate.current = null;
    places.current.clear();
    setHovered(null);
    setOpen(false);
  };
  const pickAt = (x: number, y: number) => {
    const next =
      groups
        .flatMap(({ items }) => items)
        .find(({ id }) => {
          const at = places.current.get(id);
          return at && x >= at.x && x < at.x + at.width && y >= at.y && y < at.y + at.height;
        }) ?? null;
    if (next && next.id !== candidate.current?.id) tick();
    candidate.current = next;
    setHovered(next?.id ?? null);
  };
  const pan = useStablePan({
    onStartShouldSetPanResponderCapture: () => true,
    onPanResponderGrant: () => {
      close();
      timer.current = setTimeout(hold, 220);
    },
    onPanResponderMove: (_event, gesture) => {
      if (holding.current) pickAt(gesture.moveX, gesture.moveY);
      else if (Math.abs(gesture.dx) + Math.abs(gesture.dy) > 14) hold();
    },
    onPanResponderRelease: (_event, gesture) => {
      const held = holding.current;
      // No move reports 0, 0: a hold let go where it began picks nothing.
      if (held) pickAt(gesture.moveX, gesture.moveY);
      const chosen = candidate.current;
      close();
      if (chosen) chosen.onPress();
      else if (!held) showMenu();
    },
    onPanResponderTerminate: close,
    onPanResponderTerminationRequest: () => false,
  });
  return (
    <View style={styles.pillArea}>
      <View {...pan.panHandlers}>
        <Pressable
          ref={pill}
          accessibilityRole="button"
          accessibilityLabel={`${label}, go to another workspace`}
          accessibilityHint="Hold and slide to jump to a workspace."
          accessibilityState={{ expanded: anchor !== null }}
          onPress={showMenu}
          onAccessibilityTap={showMenu}
          style={[styles.pill, { backgroundColor: tone.fill }]}
        >
          <Icon name={icon} size={20} filled color={tone.ink} />
          <Text
            numberOfLines={1}
            maxFontSizeMultiplier={1.3}
            style={[styles.name, { color: tone.ink }]}
          >
            {label}
          </Text>
          <Chevron direction="down" color={tone.ink} />
        </Pressable>
      </View>
      {open && (
        <View
          pointerEvents="none"
          style={[styles.menu, { width: Math.min(dropdownDetailWidth, windowWidth - barSide * 2) }]}
        >
          <WorkspacePicker
            groups={groups}
            hovered={hovered}
            onPlace={(id, at) => places.current.set(id, at)}
          />
        </View>
      )}
      <DropdownMenu
        anchor={anchor}
        label="Go to"
        groups={groups}
        onClose={() => setAnchor(null)}
        onClosed={() => {
          if (pill.current) AccessibilityInfo.sendAccessibilityEvent?.(pill.current, "focus");
        }}
      />
    </View>
  );
}

const barSide = 18;
const styles = StyleSheet.create({
  bar: {
    zIndex: 10,
    height: headerSize,
    marginTop: 6,
    marginBottom: 12,
    marginHorizontal: barSide,
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
  },
  space: { flex: 1 },
  pillArea: { zIndex: 1, flexShrink: 1 },
  pill: {
    height: headerSize,
    borderRadius: headerSize / 2,
    paddingLeft: 12,
    paddingRight: 14,
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
  },
  name: { fontSize: 17, fontWeight: "600", flexShrink: 1 },
  title: { flex: 1, fontSize: 17, fontWeight: "600", textAlign: "center" },
  field: {
    flex: 1,
    height: headerSize,
    borderRadius: headerSize / 2,
    paddingLeft: 14,
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
  },
  input: { flex: 1, minWidth: 0, fontSize: 16, height: headerSize, paddingVertical: 0 },
  menu: { position: "absolute", top: headerSize + 6, left: 0 },
});
