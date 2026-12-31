import {
  createTaskInputSchema,
  knowledgeSummary,
  type SearchableWorkspace,
  type WorkspaceSearchResult,
} from "@personal-os/domain";
import { useQuery } from "@tanstack/react-query";
import { randomUUID } from "expo-crypto";
import { type Href, router, useLocalSearchParams } from "expo-router";
import { Fragment, type ReactNode, useState } from "react";
import {
  ActivityIndicator,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { FilterChip } from "../../components/filter-chip";
import { headerSize } from "../../components/header-circle";
import { askHeader } from "../../components/header-page";
import { Icon, type IconName } from "../../components/icons";
import { dragDismissMode } from "../../components/keyboard-dismiss";
import { roundButtonTone } from "../../components/round-button";
import { useWorkspaceAccess } from "../../navigation/access";
import { leaveTo } from "../../navigation/leave-to";
import { workspaceApp } from "../../navigation/workspace-app";
import { useTheme } from "../../theme";
import { useAuth } from "../auth/context";
import { useShownTimeZone } from "../calendar/shown-zone";
import { isSentence, memoryStatement, memoryStatus } from "../knowledge/presentation";
import { managerDraft } from "../manager/conversation-draft";
import {
  opensSettings,
  searchSettings,
  settingsDestinations,
  settingsPath,
} from "../settings/navigation";
import { useTaskAction, useTaskApi } from "../tasks/data";
import { nameList, searchWorkspaces, useWorkspaceSearch } from "./data";
import { searchResultIcon, searchResultLine, searchTitleRank } from "./destinations";
import { openSearchResult } from "./open-result";

type Row = {
  key: string;
  /** Whose color the icon sits on; null is a neutral one. */
  workspace: SearchableWorkspace | "index" | null;
  icon: IconName;
  title: string;
  detail?: string | undefined;
  value?: string | undefined;
  onPress: () => void;
};

/** Memories about the words, for an account that has Memory. They need no settings of their own. */
function useMemories(text: string, on: boolean) {
  const { session, state } = useAuth();
  const owner = state.user?.id;
  return useQuery({
    queryKey: ["workspace-search", owner, "memory", text],
    queryFn: () => session.api().searchKnowledge({ text, limit: 5 }),
    enabled: on && !!owner && text.length > 0,
    staleTime: 0,
    gcTime: 0,
    // The rest of the search works without memories, so a failed read stays quiet.
    meta: { scopedReadFeedback: true },
  });
}

/** One search for everything: the best match, what else is about it, and what to do with the words. */
export function SearchScreen() {
  const t = useTheme();
  const insets = useSafeAreaInsets();
  const access = useWorkspaceAccess();
  const { state, session } = useAuth();
  const zone = useShownTimeZone();
  const { q = "", page } = useLocalSearchParams<{ q?: string; page?: string }>();
  const [query, setQuery] = useState(q);
  const [archiveOverride, setArchiveOverride] = useState<boolean | null>(null);
  const text = query.trim();
  // An app that is one workspace searches that one.
  const scope = searchWorkspaces.filter(
    (workspace) => access.includes(workspace) && (!workspaceApp || workspace === workspaceApp),
  );
  const memory = access.full && !workspaceApp;
  const search = useWorkspaceSearch(scope, query, archiveOverride);
  // Asked once the workspaces have answered, so typing doesn't ask for every letter.
  const memories = useMemories(text, memory && !search.searching);
  const api = useTaskApi();
  const action = useTaskAction();
  const close = () => leaveTo("/");

  const ranked = search.groups
    .flatMap(({ workspace, items }) => items.map((item) => ({ workspace, item })))
    .map((match, order) => ({ ...match, order, rank: searchTitleRank(match.item.title, text) }))
    .sort((a, b) => b.rank - a.rank || a.order - b.order)
    .map(({ workspace, item, rank }) => ({ rank, row: resultRow(workspace, item, zone) }));
  const remembered: Row[] = (text && memories.data ? memories.data.items : []).map((record) => {
    const isPrivate = record.sensitivity === "sensitive";
    // A sentence is titled by its own first words, so a private one is not named at all.
    const unnamed = isPrivate && isSentence(record.content);
    return {
      key: `memory:${record.id}`,
      workspace: null,
      icon: "memory",
      title: unnamed
        ? "Private memory"
        : isPrivate
          ? knowledgeSummary(record.content).title
          : memoryStatement(record),
      detail: [isPrivate && !unnamed ? "Private memory" : "Memory", memoryStatus(record)]
        .filter(Boolean)
        .join(" · "),
      onPress: () => router.push({ pathname: "/memory", params: { id: record.id } }),
    };
  });
  // A settings page follows the records that answer the words as well as it does.
  const [best, ...others] = [
    ...ranked,
    ...remembered.map((row) => ({ rank: 0, row })),
    ...settingsRows(text, access),
  ]
    .sort((a, b) => b.rank - a.rank)
    .map(({ row }) => row);
  const answered = search.groups.filter((group) => group.status === "ready");
  const failed = search.groups.filter((group) => group.status === "failed");

  const filterPage = () => {
    askHeader({ filter: text });
    close();
  };
  const ask = () => {
    const draft = managerDraft.forOwner(state.user?.id, session.epoch());
    // Never write over a message the person has already started.
    if (!draft.read().text.trim()) draft.change(text, null, []);
    router.push("/agent-chat");
  };
  const addTask = () =>
    void action.run(
      "Adding the task…",
      () =>
        api.createTask(createTaskInputSchema.parse({ title: text, idempotencyKey: randomUUID() })),
      undefined,
      undefined,
      () => ({ message: `Added “${text}”` }),
      (task) => api.trashTask(task.id, { expectedRevision: task.revision }),
    );
  const actions: Row[] = [
    ...(page
      ? [
          {
            key: "filter",
            workspace: null,
            icon: "search" as const,
            title: `Show only “${text}”${page.toLowerCase() === workspaceApp ? " on this page" : ` in ${page}`}`,
            onPress: filterPage,
          },
        ]
      : []),
    ...(scope.includes("tasks")
      ? [
          {
            key: "task",
            workspace: "tasks" as const,
            icon: "add" as const,
            title: `Add task “${text}”`,
            onPress: addTask,
          },
        ]
      : []),
    ...(access.full
      ? [
          {
            key: "ask",
            workspace: "index" as const,
            icon: "comment" as const,
            title: `Ask about “${text}”`,
            onPress: ask,
          },
        ]
      : []),
  ];

  return (
    <View style={{ flex: 1, backgroundColor: t.canvas, paddingTop: insets.top + 8 }}>
      <View style={[styles.field, { backgroundColor: t.surface }]}>
        <Icon name="search" size={20} color={t.secondary} />
        <TextInput
          autoFocus
          value={query}
          onChangeText={setQuery}
          onSubmitEditing={() => {
            if (page && text) filterPage();
          }}
          accessibilityLabel={workspaceApp ? "Search" : "Search everything"}
          placeholder="Search"
          placeholderTextColor={t.secondary}
          returnKeyType="search"
          maxLength={200}
          maxFontSizeMultiplier={1.4}
          autoCorrect={false}
          style={[styles.input, { color: t.ink }]}
        />
        {search.searching && (
          <ActivityIndicator accessibilityLabel="Searching" color={t.secondary} />
        )}
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Close"
          onPress={close}
          style={styles.close}
        >
          <Icon name="cancel" size={20} color={t.ink} />
        </Pressable>
      </View>
      <ScrollView
        keyboardShouldPersistTaps="handled"
        keyboardDismissMode={dragDismissMode()}
        automaticallyAdjustKeyboardInsets
        contentContainerStyle={{
          paddingHorizontal: 18,
          paddingTop: 12,
          paddingBottom: insets.bottom + 24,
          gap: 12,
        }}
      >
        {!text ? (
          <Text style={[styles.note, { color: t.secondary }]}>
            {workspaceApp
              ? workspaceApp === "notes"
                ? "Type to filter your notes."
                : "Find anything here, or a setting."
              : `Find anything in ${nameList([...scope.map(titleCase), ...(memory ? ["Memory"] : []), "Settings"])}.`}
          </Text>
        ) : (
          <>
            {best ? (
              <Group rows={[{ ...best, value: best.value ?? "Open" }]} />
            ) : (
              !search.searching &&
              answered.length > 0 && (
                <Text style={[styles.note, { color: t.secondary }]}>
                  {workspaceApp
                    ? "No matches."
                    : `No matches in ${nameList(answered.map((group) => titleCase(group.workspace)))}.`}
                </Text>
              )
            )}
            {others.length > 0 && (
              <>
                <Heading>Also about this</Heading>
                <Group rows={others} />
              </>
            )}
            {search.groups.some((group) => group.more) && (
              <Text style={{ color: t.secondary, fontSize: 13 }}>
                There’s more. Keep typing to narrow it.
              </Text>
            )}
            {search.groups.some((group) => group.partial) && (
              <Text style={{ color: t.secondary, fontSize: 13 }}>
                Only email subjects and people were searched. Add a longer word to look inside
                emails.
              </Text>
            )}
            {actions.length > 0 && (
              <>
                <Heading>Do</Heading>
                <Group rows={actions} />
              </>
            )}
            <View style={styles.chips}>
              {!search.searching && failed.length > 0 && (
                <FilterChip
                  label={
                    workspaceApp
                      ? "Search again"
                      : `Search ${nameList(failed.map((group) => titleCase(group.workspace)))} again`
                  }
                  icon="refresh"
                  selected={false}
                  color={t.ink}
                  onPress={() => void search.retry()}
                />
              )}
              <FilterChip
                label="Include archive"
                icon="archive"
                selected={search.includeArchived}
                color={t.ink}
                onPress={() => setArchiveOverride(!search.includeArchived)}
              />
            </View>
          </>
        )}
      </ScrollView>
    </View>
  );
}

const titleCase = (word: string) => word.charAt(0).toUpperCase() + word.slice(1);

/** The settings pages this account has that are about the words. One letter is about them all. */
function settingsRows(
  text: string,
  access: ReturnType<typeof useWorkspaceAccess>,
): { rank: number; row: Row }[] {
  if (text.length < 2) return [];
  const available = settingsDestinations
    .filter(({ id }) => opensSettings(access, id) && (!workspaceApp || id === workspaceApp))
    .map(({ id }) => id);
  // An app of its own calls its page "Settings", so that word finds it too.
  const named = !!workspaceApp && "settings".startsWith(text.trim().toLowerCase());
  return searchSettings(named ? "" : text, available).map(({ id, label, group, icon }) => ({
    rank: searchTitleRank(named ? "Settings" : label, text),
    row: {
      key: `settings:${id}`,
      workspace: null,
      icon,
      // "Mail" alone would read as the workspace.
      title:
        group !== "Workspaces" ? label : id === workspaceApp ? "Settings" : `${label} settings`,
      // In its own app the title already says it.
      ...(id !== workspaceApp && { detail: `Settings · ${group}` }),
      onPress: () => router.push(settingsPath(id) as Href),
    },
  }));
}

function resultRow(
  workspace: SearchableWorkspace,
  item: WorkspaceSearchResult,
  timeZone: string,
): Row {
  const { detail, amount } = searchResultLine(item, timeZone);
  return {
    key: `${workspace}:${item.kind}:${item.id}`,
    workspace,
    icon: searchResultIcon(workspace, item.kind),
    title: item.title.trim() || `Untitled ${item.kind.toLowerCase()}`,
    detail,
    value: amount,
    onPress: () => openSearchResult(workspace, item),
  };
}

function Heading({ children }: { children: ReactNode }) {
  const t = useTheme();
  return (
    <Text
      accessibilityRole="header"
      maxFontSizeMultiplier={1.6}
      style={{ color: t.ink, fontSize: 20, fontWeight: "700", marginTop: 10 }}
    >
      {children}
    </Text>
  );
}

function Group({ rows }: { rows: readonly Row[] }) {
  const t = useTheme();
  return (
    <View style={{ borderRadius: 20, overflow: "hidden", backgroundColor: t.surface }}>
      {rows.map((row, index) => {
        const tile = row.workspace
          ? roundButtonTone(t, row.workspace)
          : { fill: "#55555c", ink: t.white };
        return (
          <Fragment key={row.key}>
            {index > 0 && (
              <View style={{ height: StyleSheet.hairlineWidth, backgroundColor: t.line }} />
            )}
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={[row.title, row.detail, row.value === "Open" ? "" : row.value]
                .filter(Boolean)
                .join(", ")}
              onPress={row.onPress}
              style={({ pressed }) => [styles.row, pressed && { backgroundColor: t.pressed }]}
            >
              <View style={[styles.tile, { backgroundColor: tile.fill }]}>
                <Icon name={row.icon} size={20} color={tile.ink} />
              </View>
              <View style={{ flex: 1, minWidth: 0 }}>
                <Text numberOfLines={2} style={{ color: t.ink, fontSize: 16, fontWeight: "500" }}>
                  {row.title}
                </Text>
                {!!row.detail && (
                  <Text
                    numberOfLines={1}
                    style={{ color: t.secondary, fontSize: 13, marginTop: 1 }}
                  >
                    {row.detail}
                  </Text>
                )}
              </View>
              {!!row.value && (
                <Text style={{ color: t.ink, fontSize: 16, fontVariant: ["tabular-nums"] }}>
                  {row.value}
                </Text>
              )}
            </Pressable>
          </Fragment>
        );
      })}
    </View>
  );
}
const styles = StyleSheet.create({
  field: {
    marginHorizontal: 18,
    height: 48,
    borderRadius: 24,
    paddingLeft: 14,
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
  },
  input: { flex: 1, minWidth: 0, height: 48, fontSize: 16, paddingVertical: 0 },
  close: { width: headerSize, height: 48, alignItems: "center", justifyContent: "center" },
  note: { fontSize: 16, textAlign: "center", marginTop: 40, marginBottom: 20 },
  chips: { flexDirection: "row", flexWrap: "wrap", gap: 8, marginTop: 4 },
  row: {
    minHeight: 60,
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
    paddingHorizontal: 16,
    paddingVertical: 12,
  },
  tile: { width: 36, height: 36, borderRadius: 11, alignItems: "center", justifyContent: "center" },
});
