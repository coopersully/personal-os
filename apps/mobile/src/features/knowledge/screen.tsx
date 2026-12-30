import {
  type KnowledgeCluster,
  type KnowledgeOverview,
  type KnowledgeOverviewMemory,
  type KnowledgeQuery,
  type KnowledgeRecord,
  knowledgeOriginSchema,
  knowledgeTagsMax,
  knowledgeWorkspaceSchema,
} from "@personal-os/domain";
import { randomUUID } from "expo-crypto";
import { Stack, useFocusEffect, useLocalSearchParams, usePreventRemove } from "expo-router";
import { type ReactNode, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { ScrollView, View } from "react-native";
import { actionToast } from "../../components/action-toast";
import { editorDismissOptions, stackChromeOptions } from "../../components/editor-header";
import { FilterChip } from "../../components/filter-chip";
import { SearchField } from "../../components/forms/form-rows";
import { FloatingAdd } from "../../components/forms/form-save";
import { Icon } from "../../components/icons";
import { hasPictures } from "../../components/picture-chrome";
import { RecordRow } from "../../components/record-row";
import { SettingsAccentProvider, useSettingsAccent } from "../../components/settings-accent";
import { WorkspaceChrome } from "../../components/workspace-chrome";
import { leaveTo } from "../../navigation/leave-to";
import { useTheme } from "../../theme";
import { useAuth } from "../auth/context";
import { confirmDiscard, Section } from "../goals/controls";
import { SettingsActionRow } from "../settings/settings-row";
import { SettingsViewSwitcher } from "../settings/view-switcher";
import {
  type Feedback,
  type MemoryAccess,
  type MemoryApi,
  readMemory,
  statusOf,
  useMemoryCommands,
  useMemoryResource,
  useMutationKey,
  useVisitAuthority,
} from "./authority";
import { MemoryBody, MemoryChoice, MemoryReadState, MemoryText, plainHeader } from "./controls";
import { type BackHandler, MemoryDetail } from "./detail";
import { MemoryEditor } from "./editor";
import { MemoryPage } from "./page";
import {
  memoryContent,
  memoryFreshness,
  memoryKinds,
  memoryLabels,
  memoryStatement,
  memoryStatus,
  memorySummary,
  originLabels,
} from "./presentation";
import { type MemoryHold, useMemoryHold } from "./row-actions";
import { memoryExportMode, shareMemoryPage } from "./share";
import { MemoryGroup, MemorySky, useMemoryOverview } from "./sky";
import { MemoryTags } from "./tags";

type Destination =
  | { kind: "list" }
  | {
      kind: "detail";
      id: string;
      edit?: KnowledgeRecord["content"];
      editing?: boolean;
      more?: boolean;
    }
  | { kind: "add" }
  | { kind: "tags" };
const listDestination: Destination = { kind: "list" };
/** What "list" is on iPhone, which opens on the sky. The browser always shows every memory. */
type Place =
  | { kind: "sky" }
  | { kind: "all" }
  | { kind: "cluster"; id: KnowledgeCluster }
  | { kind: "private" };
const home: Place = hasPictures ? { kind: "sky" } : { kind: "all" };

const views = ["all", "conflicts", "archived", "trash"] as const;
type ViewMode = (typeof views)[number];
const viewOptions = [
  { value: "all", label: "All" },
  { value: "conflicts", label: "Conflicts" },
  { value: "archived", label: "Archived", icon: "archive" },
  { value: "trash", label: "Trash", icon: "trash" },
] as const;
/** What the list shows. It lives with the visit, so opening a memory and going back keeps it. */
export type ListState = {
  view: ViewMode;
  draft: string;
  text: string;
  tags: string[];
  kind?: KnowledgeQuery["kind"];
  workspace?: KnowledgeQuery["workspace"];
  origin?: KnowledgeQuery["origin"];
  filters: boolean;
};
const initialList: ListState = { view: "all", draft: "", text: "", tags: [], filters: false };

/** At most `limit` UTF-16 units, never ending inside a character (half an emoji is invalid). */
function clipText(text: string, limit: number) {
  if (text.length <= limit) return text;
  const clipped = text.slice(0, limit);
  const last = clipped.charCodeAt(limit - 1);
  return last >= 0xd800 && last <= 0xdbff ? clipped.slice(0, -1) : clipped;
}

function listQuery({ view, text, tags, kind, workspace, origin }: ListState): KnowledgeQuery {
  return {
    ...(text ? { text } : {}),
    ...(tags.length ? { tags } : {}),
    ...(kind ? { kind } : {}),
    ...(workspace ? { workspace } : {}),
    ...(origin ? { origin } : {}),
    ...(view === "conflicts"
      ? { hasConflict: true }
      : view === "archived"
        ? { status: "archived" }
        : view === "trash"
          ? { status: "trashed" }
          : {}),
  };
}

export function MemoryScreen() {
  const { state, session } = useAuth();
  const { id: linked } = useLocalSearchParams<{ id?: string }>();
  const [focused, setFocused] = useState(false);
  const focusedRef = useRef(false);
  useFocusEffect(
    useCallback(() => {
      focusedRef.current = true;
      setFocused(true);
      return () => {
        focusedRef.current = false;
        setFocused(false);
      };
    }, []),
  );
  const epoch = session.epoch();
  const signedIn = useCallback(
    () => focusedRef.current && session.epoch() === epoch,
    [session, epoch],
  );
  // Everything read here lives in this visit; signing out unmounts it, so nothing outlives the
  // owner, and there is no offline copy or write queue to clear.
  if (!focused || state.status !== "signedIn") return null;
  return (
    <SettingsAccentProvider>
      <MemoryVisit
        key={`${state.user.id}:${epoch}:${linked ?? ""}`}
        apiFactory={session.api}
        signedIn={signedIn}
        linked={linked}
      />
    </SettingsAccentProvider>
  );
}

function MemoryVisit({
  apiFactory,
  signedIn,
  linked,
}: {
  apiFactory: () => MemoryApi;
  signedIn: () => boolean;
  /** The memory this page was opened on, from search. Closing it goes back there. */
  linked?: string | undefined;
}) {
  const [api] = useState(apiFactory);
  const visit = useVisitAuthority(signedIn);
  const [generation, setGeneration] = useState(0);
  const [destination, setDestination] = useState<Destination>(
    linked ? { kind: "detail", id: linked } : listDestination,
  );
  const [place, setPlace] = useState(home);
  // What the last read showed, so a change doesn't empty the sky. It ends with this visit.
  const kept = useRef<KnowledgeOverview | undefined>(undefined);
  const [list, setList] = useState(initialList);
  const seenEpoch = useRef<number>(undefined);
  const operations = useMemoryCommands(visit.capture);
  const invalidate = visit.invalidate;
  const { finish } = operations;

  const revalidate = useCallback(
    (next: Destination = listDestination) => {
      invalidate();
      seenEpoch.current = undefined;
      setDestination(next);
      setGeneration((value) => value + 1);
    },
    [invalidate],
  );

  const access = useMemo<MemoryAccess>(
    () => ({
      capture: visit.capture,
      recover(error, cursor) {
        if (!(cursor && statusOf(error) === 409)) return false;
        revalidate();
        actionToast("This memory page changed. Reloading saved memory.").error();
        return true;
      },
      observe({ epoch }) {
        if (seenEpoch.current !== undefined && seenEpoch.current !== epoch) {
          revalidate();
          return false;
        }
        seenEpoch.current = epoch;
        return true;
      },
    }),
    [visit.capture, revalidate],
  );

  return (
    <PrivateMemory
      key={generation}
      {...{ api, access, list, setList, revalidate, place, setPlace, kept, linked }}
      initial={destination}
      retain={finish}
    />
  );
}

type PrivateProps = {
  api: MemoryApi;
  access: MemoryAccess;
  initial: Destination;
  list: ListState;
  setList: (update: (list: ListState) => ListState) => void;
  revalidate: (next?: Destination) => void;
  retain: (id: string, feedback: Feedback) => void;
  place: Place;
  setPlace: (place: Place) => void;
  kept: { current: KnowledgeOverview | undefined };
  linked: string | undefined;
};
function PrivateMemory({
  api,
  access,
  initial,
  list,
  setList,
  revalidate,
  retain,
  place,
  setPlace,
  kept,
  linked,
}: PrivateProps) {
  const t = useTheme();
  const [destination, setDestination] = useState<Destination>(initial);
  const [dirty, setDirty] = useState(false);
  const commands = useMemoryCommands(access.capture, access.recover);
  const back: BackHandler = useRef(undefined);
  const overview = useMemoryOverview(api, access, kept);
  const [leaving, setLeaving] = useState(false);
  useEffect(() => {
    if (leaving) leaveTo("/memory");
  }, [leaving]);
  const close = () => {
    setDirty(false);
    if (destination.kind === "detail" && destination.id === linked && !leaving) setLeaving(true);
    else setDestination(listDestination);
  };
  const goHome = () => setPlace(home);
  function closeAdd() {
    // Leaving during a save fences it: its result no longer reaches this screen.
    if (commands.busy) revalidate();
    else if (dirty) confirmDiscard(close);
    else close();
  }
  // Native back leaves an open memory, the editor or tags for the list, not the Memory screen.
  usePreventRemove(!leaving && (destination.kind !== "list" || place.kind !== home.kind), () => {
    if (destination.kind === "list") goHome();
    else if (destination.kind === "add") closeAdd();
    else if (destination.kind === "detail") (back.current ?? close)();
    else close();
  });
  const open = (id: string) => setDestination({ kind: "detail", id });

  const hold = useMemoryHold({
    api,
    access,
    commands,
    retain,
    correct: (id) => setDestination({ kind: "detail", id, editing: true }),
    // The sky and its groups draw from one read, so they keep their place. The full list reloads.
    changed: () => (place.kind === "all" ? revalidate() : void overview.refresh()),
    nameOf: (id) => overview.value?.memories.find((memory) => memory.id === id)?.statement,
  });

  const onAdd = () => setDestination({ kind: "add" });
  const onTags = () => setDestination({ kind: "tags" });

  if (destination.kind === "detail") {
    const { more } = destination;
    return (
      <MemoryDetail
        key={destination.id}
        {...{ api, access, open, retain, close, back, more }}
        id={destination.id}
        edit={destination.edit}
        editing={destination.editing}
        onMore={(shown) => setDestination({ kind: "detail", id: destination.id, more: shown })}
        changed={(id, edit) =>
          revalidate(
            id
              ? { kind: "detail", id, edit, ...(id === destination.id && more && { more }) }
              : listDestination,
          )
        }
      />
    );
  }
  if (destination.kind === "tags") {
    return (
      <MemoryPage title="Tags" onBack={close}>
        <MemoryTags {...{ api, access, retain }} changed={() => revalidate({ kind: "tags" })} />
      </MemoryPage>
    );
  }
  if (destination.kind === "add") {
    return (
      <>
        <Stack.Screen
          options={{
            // Memory's sky was here a moment ago, and options stay set until they are named again.
            ...stackChromeOptions(t),
            title: hasPictures ? "Remember something" : "Add memory",
            ...plainHeader,
            headerShown: true,
            ...editorDismissOptions({ label: dirty ? "Cancel" : "Close", onPress: closeAdd }),
          }}
        />
        <AddMemory
          {...{ api, access, commands, revalidate, retain }}
          known={overview.value?.memories ?? []}
          onDirty={() => setDirty(true)}
        />
      </>
    );
  }

  if (place.kind === "sky") {
    const show = (view: ViewMode) => {
      setList((current) => ({ ...current, view }));
      setPlace({ kind: "all" });
    };
    return (
      <WorkspaceChrome place="memory">
        <MemorySky
          {...{ api, access, overview, open, hold, onAdd }}
          openCluster={(id) => setPlace({ kind: "cluster", id })}
          openPrivate={() => setPlace({ kind: "private" })}
          menu={[
            ...listMenu.map(({ value, label, icon }) => ({
              id: `memory-${value}`,
              label,
              icon,
              onPress: () => show(value),
            })),
            { id: "memory-tags", label: "Tags", icon: "categoryTags", onPress: onTags },
          ]}
        />
      </WorkspaceChrome>
    );
  }
  if (place.kind !== "all")
    return (
      <WorkspaceChrome place="memory">
        <MemoryGroup
          key={place.kind === "cluster" ? place.id : "private"}
          {...{ overview, open, hold }}
          cluster={place.kind === "cluster" ? place.id : undefined}
          onBack={goHome}
        />
      </WorkspaceChrome>
    );
  return (
    <MemoryPage title={hasPictures ? "All memories" : "Memory"} onBack={goHome}>
      <MemoryList {...{ api, access, open, hold, list, setList, onAdd, onTags }} />
    </MemoryPage>
  );
}

const listMenu = [
  { value: "all", label: "All memories", icon: "views" },
  { value: "conflicts", label: "Conflicts", icon: "agent" },
  { value: "archived", label: "Archived", icon: "archive" },
  { value: "trash", label: "Trash", icon: "trash" },
] as const;

/** Replaces a memory with the one just saved. False when it changed or couldn't be reached. */
async function retire(api: MemoryApi, id: string, replacementId: string) {
  try {
    const old = await api.getKnowledge({ id });
    if ("state" in old) return true;
    await api.updateKnowledge({
      action: "supersede",
      recordId: id,
      expectedRevision: old.revision,
      replacementId,
      mutationKey: randomUUID(),
    });
    return true;
  } catch {
    return false;
  }
}

/** The memory a new one will replace, or a word on why it can't be replaced from here. */
async function readReplaced(api: MemoryApi, access: MemoryAccess, id: string) {
  try {
    const old = await readMemory(access, new AbortController().signal, () =>
      api.getKnowledge({ id }),
    );
    if (!old) return undefined;
    if ("state" in old || old.trashedAt || old.status === "superseded") {
      actionToast("That memory is already gone.").info();
      return undefined;
    }
    // A new memory is readable until it is blocked. Editing the old one never opens it.
    if (old.agentAccess === "blocked") {
      actionToast("That memory is hidden from agents.").info({
        description: "Open it and choose Correct it, so it stays hidden.",
      });
      return undefined;
    }
    return old;
  } catch {
    actionToast("Couldn’t read the memory to replace.").error();
    return undefined;
  }
}

/** One Add session. It owns the mutation keys, so leaving the editor starts the next one fresh. */
function AddMemory({
  api,
  access,
  commands,
  revalidate,
  retain,
  onDirty,
  known,
}: Pick<PrivateProps, "api" | "access" | "revalidate" | "retain"> & {
  known: readonly KnowledgeOverviewMemory[];
  commands: ReturnType<typeof useMemoryCommands>;
  onDirty: () => void;
}) {
  const mutationKey = useMutationKey();
  return (
    <MemoryEditor
      mode="add"
      known={known}
      disabled={commands.busy}
      onDirty={onDirty}
      onInvalid={() => actionToast("Check the memory fields and try again.").error()}
      onReplace={(id) => readReplaced(api, access, id)}
      onSave={(input, replaces) => {
        if ("action" in input) return;
        const { mutationKey: _key, ...body } = input;
        void commands.run({
          loading: "Saving memory…",
          failure: "Couldn’t confirm this memory was saved. You can retry the same entry.",
          request: async () => {
            const value = await api.saveKnowledge({ ...input, mutationKey: mutationKey(body) });
            const kept =
              replaces && value.outcome === "readable"
                ? !(await retire(api, replaces, value.record.id))
                : false;
            return { value, kept };
          },
          complete: ({ value, kept }) => {
            revalidate(
              value.outcome === "readable"
                ? { kind: "detail", id: value.record.id }
                : listDestination,
            );
            if (kept)
              return {
                message: "Memory saved.",
                description: "The old one couldn’t be replaced. Both are kept.",
                tone: "info",
              };
            return {
              message:
                value.outcome === "readable" ? "Memory saved." : "This memory is unavailable.",
            };
          },
          retain,
        });
      }}
      layout={(fields, save) => <MemoryBody save={save}>{fields}</MemoryBody>}
    />
  );
}

type ListProps = {
  api: MemoryApi;
  access: MemoryAccess;
  list: ListState;
  setList: PrivateProps["setList"];
  open: (id: string) => void;
  hold: MemoryHold;
  onAdd: () => void;
  onTags: () => void;
};
type SearchPage = Awaited<ReturnType<MemoryApi["searchKnowledge"]>>;

function MemoryList({ api, access, list, setList, open, hold, onAdd, onTags }: ListProps) {
  // Typing a search or opening filters changes the list state, not the query: no reload.
  const queryKey = JSON.stringify(listQuery(list));
  const query = useMemo<KnowledgeQuery>(() => JSON.parse(queryKey), [queryKey]);
  const change = (update: Partial<ListState>) => setList((current) => ({ ...current, ...update }));
  const load = useCallback(
    (signal: AbortSignal) =>
      readMemory(access, signal, () => api.searchKnowledge(query), {
        epoch: (result) => result.epoch,
      }),
    [access, api, query],
  );
  const loadTags = useCallback(
    (signal: AbortSignal) => readMemory(access, signal, () => api.listKnowledgeTags()),
    [access, api],
  );
  const tagIndex = useMemoryResource(loadTags);
  const commands = useMemoryCommands(access.capture, access.recover);
  const [exportPosition, setExportPosition] = useState<{ cursor?: string; page: number }>({
    page: 1,
  });
  const accent = useSettingsAccent();

  const mode = memoryExportMode();
  const download = mode === "download";
  function share() {
    const { cursor, page } = exportPosition;
    void commands.run({
      loading: "Preparing memory export…",
      failure: "Couldn’t export memory. Try again.",
      cursor: Boolean(cursor),
      request: async (canPublish) => {
        if (memoryExportMode() === "unavailable") throw new Error("unsupported");
        const result = await api.exportKnowledge({ cursor });
        if (!canPublish() || !access.observe(result)) return;
        if (result.state === "unavailable") return { result, shared: false };
        const shared = await shareMemoryPage(result, page, canPublish);
        return { result, shared };
      },
      complete: (exported) => {
        if (!exported) return;
        const { result, shared } = exported;
        if (result.state === "unavailable")
          return { message: "Memory export is unavailable.", tone: "error" };
        if (!shared) return;
        setExportPosition(
          result.nextCursor ? { cursor: result.nextCursor, page: page + 1 } : { page: 1 },
        );
        return {
          message: download
            ? result.nextCursor
              ? `Download requested for page ${page}. Download the next page to continue.`
              : "Memory download requested."
            : result.nextCursor
              ? `Shared export page ${page}. Share the next page to continue.`
              : "Memory export shared.",
          ...(result.state === "partial" && {
            description: "The file includes available revisions.",
          }),
        };
      },
      rejected: (error) =>
        error instanceof Error && error.message === "unsupported"
          ? "Sharing files isn’t available on this device."
          : undefined,
    });
  }

  const tags = tagIndex.value?.tags ?? [];
  // Selected tags stay visible even when the index no longer lists them.
  const chips = [...new Set([...list.tags, ...tags.map((tag) => tag.name)])];
  return (
    <MemoryListResults
      key={queryKey}
      {...{ api, access, query, load, open, hold }}
      view={list.view}
      filtered={Object.keys(query).some((key) => key !== "status" && key !== "hasConflict")}
      refreshTags={tagIndex.refresh}
      disabled={commands.busy}
      add={
        list.view === "trash" ? null : (
          <FloatingAdd label="Add memory" onPress={onAdd} disabled={commands.busy} />
        )
      }
      header={(pending) => (
        <>
          <SettingsViewSwitcher
            value={list.view}
            options={viewOptions}
            onChange={(value) => {
              const view = views.find((entry) => entry === value);
              if (view && !pending) change({ view });
            }}
          />
          {/* On iPhone the header searches memory with everything else; this narrows the list. */}
          {(!hasPictures || list.filters || !!list.text) && (
            <SearchField
              accessibilityLabel="Search memory"
              placeholder="Search memory"
              clearButtonMode="while-editing"
              editable={!pending}
              value={list.draft}
              onChangeText={(value) => {
                const draft = clipText(value, 500);
                // Emptying the field ends the search; anything else waits for the Search key.
                change(draft ? { draft } : { draft, text: "" });
              }}
              onSubmitEditing={() => change({ text: list.draft.trim() })}
            />
          )}
          <Section>
            <SettingsActionRow
              label={list.filters ? "Hide filters" : "Filters"}
              disabled={pending}
              onPress={() => change({ filters: !list.filters })}
            />
          </Section>
          {chips.length > 0 && (
            <ScrollView horizontal showsHorizontalScrollIndicator={false}>
              <View style={{ flexDirection: "row", gap: 8 }}>
                {chips.map((tag) => {
                  const selected = list.tags.includes(tag);
                  return (
                    <FilterChip
                      key={tag}
                      label={`#${tag}`}
                      icon="categoryTags"
                      selected={selected}
                      color={accent}
                      // A search takes at most 8 tags; unselected chips wait until one is freed.
                      disabled={!selected && list.tags.length >= knowledgeTagsMax}
                      onPress={() => {
                        if (pending) return;
                        change({
                          tags: selected
                            ? list.tags.filter((entry) => entry !== tag)
                            : [...list.tags, tag],
                        });
                      }}
                    />
                  );
                })}
              </View>
            </ScrollView>
          )}
          {list.filters && (
            <Section title="Filters">
              <MemoryChoice
                label="Type"
                value={list.kind ?? ""}
                choices={["", ...memoryKinds]}
                labels={{ "": "All types" }}
                onChange={(kind) => change({ kind: kind || undefined })}
                disabled={pending}
              />
              <MemoryChoice
                label="Workspace"
                value={list.workspace ?? ""}
                choices={["", ...knowledgeWorkspaceSchema.options]}
                labels={{ "": "All workspaces" }}
                onChange={(workspace) => change({ workspace: workspace || undefined })}
                disabled={pending}
              />
              <MemoryChoice
                label="Origin"
                value={list.origin ?? ""}
                choices={["", ...knowledgeOriginSchema.options]}
                labels={{ "": "Stated and inferred", ...originLabels }}
                onChange={(origin) => change({ origin: origin || undefined })}
                disabled={pending}
              />
            </Section>
          )}
        </>
      )}
      footer={(pending) => (
        <Section title="Manage memory">
          <SettingsActionRow
            label="Manage tags"
            icon="categoryTags"
            onPress={onTags}
            disabled={pending}
          />
          {mode !== "unavailable" && (
            <SettingsActionRow
              label={
                download
                  ? exportPosition.cursor
                    ? "Download next export page"
                    : "Download memory export"
                  : exportPosition.cursor
                    ? "Share next export page"
                    : "Share memory export"
              }
              icon="send"
              onPress={share}
              disabled={pending}
            />
          )}
          {mode === "unavailable" && (
            <View style={{ paddingHorizontal: 16, paddingBottom: 12 }}>
              <MemoryText>Sharing files isn’t available on this device.</MemoryText>
            </View>
          )}
        </Section>
      )}
    />
  );
}

const partialText = "Some memories couldn’t be shown right now.";
const emptyText: Record<ViewMode, string> = {
  all: "No memories yet. Agents save what you tell them, and you can add your own.",
  conflicts: "No conflicts. When an agent proposes a change to a memory you hold, it shows here.",
  archived: "No archived memories.",
  trash: "Trash is empty. Memories you move here are deleted for good after 30 days.",
};

function MemoryListResults({
  api,
  access,
  query,
  view,
  filtered,
  load,
  refreshTags,
  open,
  hold,
  header,
  footer,
  add,
  disabled,
}: Pick<ListProps, "api" | "access" | "open" | "hold"> & {
  query: KnowledgeQuery;
  view: ViewMode;
  filtered: boolean;
  load: (signal: AbortSignal) => Promise<SearchPage | undefined>;
  refreshTags: () => Promise<unknown>;
  header: (disabled: boolean) => ReactNode;
  footer: (disabled: boolean) => ReactNode;
  add: ReactNode;
  disabled: boolean;
}) {
  const list = useMemoryResource(load);
  const [more, setMore] = useState<SearchPage[]>([]);
  const commands = useMemoryCommands(access.capture, access.recover);
  const initial = list.value;
  const cursor = (more.at(-1) ?? initial)?.nextCursor;
  const pending = commands.busy || disabled;
  // Which first page the extra pages continue. A refresh installs a new one, so a page asked
  // for before it landed continues a list that is gone.
  const sequence = useRef(0);

  /** Pull-to-refresh: the native spinner, and one Sonner error if either read fails. */
  async function refresh() {
    if (pending) return;
    const results = await Promise.allSettled([
      list.refresh().then(() => {
        sequence.current += 1;
        setMore([]);
      }),
      refreshTags(),
    ]);
    const failed = results.find((result) => result.status === "rejected");
    if (failed) throw failed.reason;
  }

  const pages = initial ? [initial, ...more] : [];
  const records = pages.flatMap((result) => result.items);
  return (
    <MemoryBody onRefresh={refresh} save={add}>
      {header(pending)}
      <MemoryReadState
        {...list}
        label="saved memory"
        retry={() =>
          void list.reload().catch(() => actionToast("Couldn’t load saved memory.").error())
        }
        busy={pending}
      />
      {initial &&
        (records.length ? (
          <View style={{ gap: 8 }}>
            {records.map((record) => (
              <MemoryRow
                key={record.id}
                record={record}
                open={() => {
                  if (!pending) open(record.id);
                }}
                hold={hold}
              />
            ))}
          </View>
        ) : (
          <MemoryText>
            {initial.state === "unavailable"
              ? "Memory is unavailable right now."
              : initial.state === "partial"
                ? partialText
                : filtered
                  ? "No memories match."
                  : emptyText[view]}
          </MemoryText>
        ))}
      {records.length > 0 && pages.some((result) => result.state === "partial") && (
        <MemoryText>{partialText}</MemoryText>
      )}
      {cursor && (
        <SettingsActionRow
          label="Load more memory"
          disabled={pending}
          onPress={() => {
            const issued = sequence.current;
            void commands.run({
              loading: "Loading more memory…",
              failure: "Couldn’t load more memory.",
              cursor: true,
              request: () => api.searchKnowledge({ ...query, cursor }),
              complete: (result) => {
                if (issued !== sequence.current || !access.observe(result)) return;
                setMore((previous) => [...previous, result]);
                return { message: "More memory loaded.", tone: "info" };
              },
            });
          }}
        />
      )}
      {footer(pending)}
    </MemoryBody>
  );
}

function MemoryRow({
  record,
  open,
  hold,
}: {
  record: KnowledgeRecord;
  open: () => void;
  hold: MemoryHold;
}) {
  const { title, text } = hasPictures
    ? { title: memoryStatement(record), text: "" }
    : memorySummary(memoryContent(record));
  const t = useTheme();
  const meta = [...memoryLabels(record), memoryStatus(record), memoryFreshness(record)].filter(
    Boolean,
  );
  const tags = record.tags.map((tag) => `#${tag}`).join(" ");
  return (
    <RecordRow
      title={title}
      leading={
        <Icon
          name={record.origin === "inferred" ? "agent" : "profile"}
          size={20}
          color={t.secondary}
        />
      }
      subtitle={[text === title ? "" : text, tags, meta.join(" · ")].filter(Boolean).join("\n")}
      onPress={open}
      hold={hold(record)}
    />
  );
}
