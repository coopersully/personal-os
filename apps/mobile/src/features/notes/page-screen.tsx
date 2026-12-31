import { ApiClientError } from "@personal-os/api-client";
import {
  blocksToHtml,
  createTaskInputSchema,
  type Note,
  type NoteRecordKind,
  newBlockId,
  noteDaySchema,
  noteRecordKindSchema,
  type UpdateNoteInput,
} from "@personal-os/domain";
import { useQueryClient } from "@tanstack/react-query";
import { randomUUID } from "expo-crypto";
import { router, useLocalSearchParams, useNavigation } from "expo-router";
import { type ReactNode, use, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import {
  Platform,
  Pressable,
  Text,
  TextInput,
  type TextInputInstance,
  useWindowDimensions,
  View,
  type ViewInstance,
} from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { actionToast, type ToastId } from "../../components/action-toast";
import { Chevron } from "../../components/chevron";
import { PageProblems } from "../../components/feedback-places";
import { useFormKeyboardOffset } from "../../components/forms/form-save";
import { useWorkspaceHeader } from "../../components/header-page";
import { useHeaderRoom } from "../../components/header-room";
import { Icon } from "../../components/icons";
import { KeyboardAvoidingPage } from "../../components/keyboard-avoiding-page";
import { KeyboardScrollView } from "../../components/keyboard-scroll-view";
import { Placeholder } from "../../components/placeholder";
import type { RowAction } from "../../components/row-action-button";
import { RowActions } from "../../components/row-actions";
import { relativeTime } from "../../components/when";
import { useWorkspaceHeaderInset } from "../../components/workspace-header-inset";
import { plainReason } from "../../lib/plain-reason";
import { leaveTo } from "../../navigation/leave-to";
import { touchTarget, useTheme, withAlpha } from "../../theme";
import { useAuth } from "../auth/context";
import { leavePage } from "../shell/leave-page";
import { State } from "../tasks/ui";
import { Around } from "./around";
import { choosePictures, picturesFrom } from "./choose-pictures";
import { Collection } from "./collection";
import { useOfferedCommands } from "./commands";
import { copyText } from "./copy-text";
import { Cover } from "./cover";
import { type Beginning, useNoteChanges, useNoteSession, useSnapshot } from "./data";
import { dayAfter, dayHref, dayWord, useToday } from "./days";
import { EditorBody, EditorLists } from "./editor";
import { PageFields } from "./fields";
import { findRoot } from "./find-bar";
import { useFitHeight } from "./fit-height";
import { headingsOf } from "./headings";
import { HeadingsSheet } from "./headings-sheet";
import { HistorySheet } from "./history";
import { NoteIcon, NoteLookSheet } from "./look";
import { MarkdownSheet } from "./markdown-sheet";
import { MoveSheet } from "./move-sheet";
import { deleteForever } from "./note-rows";
import { openNote } from "./open";
import { goToHeading, hasRoom, Outline } from "./outline";
import { CloseBeside, Pane, Panes, useActivePane, useLeave } from "./pane-view";
import { addPictures } from "./pictures";
import { LinkPreview } from "./preview";
import { noteTitle, refreshLists, useNoteDay, useNoteFields, useNoteRecords } from "./queries";
import { RecordPicker } from "./record-block";
import { recordTitle } from "./record-title";
import { isBlank, type NewPage, type NoteSession } from "./session";
import { TemplateChoices, useStartFrom } from "./templates";
import { EditorBar } from "./toolbar";
import { useEditor } from "./use-editor";

const home = "/notes" as never;
const pair = (value: string | undefined) => {
  const at = value?.indexOf(":") ?? -1;
  return value && at > 0 ? ([value.slice(0, at), value.slice(at + 1)] as const) : null;
};

/** One page or collection, at `/notes/page?id=`. */
export function NotePage() {
  const { id, day } = useLocalSearchParams<{ id?: string; day?: string }>();
  if (!id && day && noteDaySchema.safeParse({ day }).success)
    return <DayPage key={day} day={day} />;
  if (!id) return <State empty="This link has no page in it." />;
  // Each page has its own words, caret and undo.
  return (
    <Panes id={id}>
      <OpenPage key={id} id={id} />
    </Panes>
  );
}

/** The page for one day, at `/notes/page?day=`. The first word written on it makes it. */
function DayPage({ day }: { day: string }) {
  const found = useNoteDay(day);
  const { data } = found;
  const start = useMemo(
    (): Beginning | null =>
      data && !data.made
        ? {
            page: { day, private: data.start.private, icon: "calendar" },
            title: data.start.title,
            blocks: data.start.blocks,
            unmade: true,
          }
        : null,
    [data, day],
  );
  if (data)
    return (
      <Panes id={data.id}>
        <OpenPage id={data.id} day={day} start={start} />
      </Panes>
    );
  return (
    <Missing>
      {found.isPending ? (
        <Placeholder label="Loading page" />
      ) : (
        <State retry={() => void found.refetch()} />
      )}
    </Missing>
  );
}

export function OpenPage({
  id,
  day,
  start: given = null,
}: {
  id: string;
  day?: string;
  start?: Beginning | null;
}) {
  const params = useLocalSearchParams<Record<string, string>>();
  const main = use(Pane) === "main";
  const fresh = main && !day && params.new === "1";
  const start = useMemo((): Beginning | null => {
    if (!fresh) return given;
    const about = pair(params.about);
    const value = pair(params.value);
    const page: NewPage = {
      ...(params.parent && { parentId: params.parent }),
      ...(params.kind === "collection" && { kind: "collection" }),
      ...(value && { properties: { [value[0]]: value[1] } }),
    };
    const kind = noteRecordKindSchema.safeParse(about?.[0]);
    return about && kind.success
      ? {
          page,
          blocks: [
            {
              id: newBlockId(),
              indent: 0,
              type: "record" as const,
              record: { kind: kind.data, id: about[1] },
            },
          ],
        }
      : { page, ...(params.title && { title: params.title }) };
  }, [fresh, given, params.title, params.about, params.kind, params.parent, params.value]);
  const navigation = useNavigation();
  const { session, page } = useNoteSession(id, start);
  const saved = !!useSnapshot(session)?.note;
  useEffect(() => {
    // From here on this address is an ordinary page, so a reload opens it again.
    if (fresh && saved)
      // This page, also when another one was opened over it meanwhile.
      navigation.setParams({
        new: undefined,
        about: undefined,
        kind: undefined,
        parent: undefined,
        value: undefined,
        title: undefined,
      } as never);
  }, [fresh, saved, navigation]);
  if (session)
    return (
      <PageView
        session={session}
        fresh={fresh}
        start={start?.page ?? {}}
        day={day ?? page.data?.day ?? null}
      />
    );
  return (
    <Missing>
      {page.isPending ? (
        <Placeholder label="Loading page" />
      ) : page.error instanceof ApiClientError && page.error.status === 404 ? (
        <State empty="This page was deleted." />
      ) : (
        <State retry={() => void page.refetch()} />
      )}
    </Missing>
  );
}

function Missing({ children }: { children: ReactNode }) {
  const t = useTheme();
  const inset = useWorkspaceHeaderInset();
  const main = use(Pane) === "main";
  return (
    <View
      style={{ flex: 1, backgroundColor: t.canvas, paddingTop: inset + 20, paddingHorizontal: 20 }}
    >
      {main ? (
        <PageHeader menu={[]} />
      ) : (
        <View style={{ alignItems: "flex-end" }}>
          <CloseBeside />
        </View>
      )}
      {children}
    </View>
  );
}
/** The header belongs to the first of two pages side by side. */
function PageHeader({ menu }: { menu: RowAction[] }) {
  useWorkspaceHeader({ menu, detail: { title: "", onBack: () => leaveTo(home) } });
  return null;
}

type Sheet = "headings" | "look" | "move" | "history" | "markdown" | null;

function PageView({
  session,
  fresh,
  start,
  day,
}: {
  session: NoteSession;
  fresh: boolean;
  start: NewPage;
  day: string | null;
}) {
  const t = useTheme();
  const { id } = session;
  const api = useAuth().session.api();
  const startFrom = useStartFrom();
  const client = useQueryClient();
  const insets = useSafeAreaInsets();
  const inset = useWorkspaceHeaderInset();
  const room = useHeaderRoom();
  const keyboard = useFormKeyboardOffset() > 0;
  const changes = useNoteChanges();
  const shown = useSnapshot(session);
  const { title = "", blocks = [], note = null, state = "saved", problem = null } = shown ?? {};
  const kind = note?.kind ?? start.kind ?? "page";
  const trashed = !!note?.trashedAt;
  const readOnly = trashed || state === "gone";
  const records = useNoteRecords(blocks);
  const [sheet, setSheet] = useState<Sheet>(null);
  const [picking, setPicking] = useState<NoteRecordKind | null>(null);

  /** A change to the page itself. The page is made first when it is only on this device. */
  const change = async (input: UpdateNoteInput, work?: ToastId): Promise<Note | null> => {
    if (await session.ensure()) return changes.update(id, input, undefined, work);
    actionToast("Couldn’t change this page").error({
      description: "nohmi can’t save right now. Try again soon.",
      ...(work && { id: work }),
    });
    return null;
  };
  const editor = useEditor(session, {
    records,
    onRecord: (one) => {
      editor.hold();
      setPicking(one);
    },
    onNewPage: async () => {
      // The page inside needs this one on the server, and is made at once so the link leads somewhere.
      const child = randomUUID();
      try {
        if (!(await session.ensure())) throw new Error("This page is not saved yet.");
        await api.createNote({ id: child, parentId: id });
      } catch (error) {
        return actionToast("Couldn’t make a page here").error(plainReason(error));
      }
      editor.record({ kind: "page", id: child });
      openNote(child);
    },
    onPictures: async (files) => {
      editor.hold();
      const added = await addPictures(api, client, () =>
        files ? picturesFrom(files) : choosePictures(),
      );
      editor.release();
      if (added.length) editor.pictures(added);
    },
    onLinkedPage: async (named) => {
      try {
        // A page named on a hidden one is hidden too, and only the saved page says whether it is.
        if (!(await session.ensure())) throw new Error("This page is not saved yet.");
        const made = await api.createNote({
          title: named,
          private: session.read().note?.private ?? true,
        });
        void refreshLists(client);
        return { kind: "page", id: made.id };
      } catch (error) {
        actionToast("Couldn’t make this page").error(plainReason(error));
        return null;
      }
    },
    onTask: async (words) => {
      try {
        const task = await api.createTask(
          createTaskInputSchema.parse({
            title: words.slice(0, 300),
            idempotencyKey: randomUUID(),
          }),
        );
        void client.invalidateQueries({ queryKey: ["tasks"] });
        return task.id;
      } catch (error) {
        actionToast("Couldn’t make a task").error(plainReason(error));
        return null;
      }
    },
  });

  // Today opens ready to be written on. A phone would cover the day with its keyboard.
  const today = useToday();
  const writes = useRef(Platform.OS === "web" && !note && day === today);
  const { start: write } = editor;
  useEffect(() => {
    if (writes.current) write();
    writes.current = false;
  }, [write]);
  const hidden = note ? note.private : !!start.private;
  /** Begins a page as a copy of this one, as it reads now. */
  const copy = async (template: boolean) => {
    const saved = (await session.save()) && session.read().note;
    if (saved) return startFrom({ ...saved, template });
    actionToast("Couldn’t copy this page").error("nohmi can’t save right now. Try again soon.");
  };
  const cover = async () => {
    const [picture] = await addPictures(api, client, () => choosePictures(1));
    if (picture) await change({ cover: picture.file });
  };
  const root = useRef<ViewInstance>(null);
  const tops = useRef(new Map<string, number>());
  const scroll = useRef<((y: number) => void) | null>(null);
  const [width, setWidth] = useState(useWindowDimensions().width);
  const headings = useMemo(
    () => headingsOf(blocks, editor.folded, records),
    [blocks, editor.folded, records],
  );
  const contents: RowAction[] =
    kind === "page" && headings.length && !hasRoom(width)
      ? [
          {
            id: "contents",
            label: "Contents",
            icon: "text",
            onPress: () => setSheet("headings"),
          },
        ]
      : [];
  const line = blocks.find((block) => block.id === editor.active);
  const lineActions = line ? editor.menu(line) : [];
  const lineRow = ({ id: key, label, icon, onPress, destructive }: RowAction) => ({
    id: key,
    label,
    icon,
    onPress,
    destructive,
  });

  const leave = useLeave();
  const trash = async () => {
    // A page nobody wrote on was never saved, so there is nothing to put in Trash.
    if (!note && !session.dirty) return leave(home);
    if (await changes.trash(id)) leave(home);
  };
  const menu: RowAction[] = readOnly
    ? trashed
      ? [
          {
            id: "restore",
            label: "Put back",
            icon: "undo",
            menuOnly: true,
            onPress: () => void changes.restore(id),
          },
          deleteForever(noteTitle({ title, kind }), async () => {
            if (await changes.remove(id)) leave("/notes/trash" as never);
          }),
        ]
      : []
    : [
        ...contents,
        {
          id: "pin",
          label: note?.pinnedAt ? "Unpin" : "Pin",
          icon: "pin",
          onPress: () => void change({ pinned: !note?.pinnedAt }),
        },
        { id: "look", label: "Icon and color", icon: "palette", onPress: () => setSheet("look") },
        ...(note?.cover
          ? []
          : [
              {
                id: "cover",
                label: "Add cover",
                icon: "fileImage" as const,
                onPress: () => void cover(),
              },
            ]),
        { id: "move", label: "Move", icon: "project", onPress: () => setSheet("move") },
        {
          id: "private",
          label: hidden ? "Show to agents" : "Hide from agents",
          icon: hidden ? "showPassword" : "lock",
          onPress: () => void change({ private: !hidden }),
        },
        ...(note
          ? [
              {
                id: "duplicate",
                label: "Duplicate",
                icon: "copy" as const,
                onPress: () => void copy(false),
              },
            ]
          : []),
        ...(day
          ? []
          : [
              {
                id: "template",
                label: note?.template ? "Stop using as template" : "Use as template",
                icon: "categoryLayers" as const,
                onPress: () => void change({ template: !note?.template }),
              },
            ]),
        {
          id: "copy-markdown",
          label: "Copy Markdown",
          icon: "copy",
          onPress: () => copyText(`${title ? `# ${title}\n\n` : ""}${editor.markdown()}`),
        },
        {
          id: "copy-html",
          label: "Copy HTML",
          icon: "code",
          onPress: () =>
            copyText(
              (title ? `<h1>${escaped(title)}</h1>\n` : "") +
                blocksToHtml(blocks, { title: recordTitle(records) }),
            ),
        },
        {
          id: "markdown",
          label: "Edit as Markdown",
          icon: "edit",
          onPress: () => {
            editor.stop();
            setSheet("markdown");
          },
        },
        ...(note
          ? [
              {
                id: "history",
                label: "History",
                icon: "clock" as const,
                onPress: () => setSheet("history"),
              },
            ]
          : []),
        {
          id: "kind",
          label: kind === "collection" ? "Turn into page" : "Turn into collection",
          icon: kind === "collection" ? ("note" as const) : ("grid" as const),
          onPress: () => void change({ kind: kind === "collection" ? "page" : "collection" }),
        },
        {
          id: "trash",
          label: "Move to Trash",
          icon: "trash",
          destructive: true,
          onPress: () => void trash(),
        },
      ];
  const pane = use(Pane);
  const active = useActivePane() === pane;
  useOfferedCommands({
    on: active,
    id,
    actions: menu,
    task: () => lineActions.find((action) => action.id === "task")?.onPress(),
    leave: editor.stop,
  });
  const web = Platform.OS === "web";
  const roomy = width >= 700;
  const path = note?.path ?? [];
  const look = {
    title,
    kind,
    icon: (note ? note.icon : start.icon) ?? null,
    color: note?.color ?? null,
  };
  const unwritten = !note && !title.trim() && isBlank(blocks) && !readOnly;
  const words = kind === "page" || !isBlank(blocks) || !!editor.active;
  return (
    <View
      ref={root}
      collapsable={false}
      nativeID={active ? findRoot : undefined}
      onLayout={({ nativeEvent }) => setWidth(nativeEvent.layout.width)}
      style={{ flex: 1, backgroundColor: t.canvas, ...room.up }}
    >
      {pane === "main" && <PageHeader menu={menu} />}
      <KeyboardAvoidingPage style={{ flex: 1 }}>
        <KeyboardScrollView
          scrollRef={scroll}
          style={room.clear}
          automaticallyAdjustKeyboardInsets={false}
          // In a browser any scroll would take the caret, also the one that keeps it in view.
          {...(web && { keyboardDismissMode: "none" as const })}
          {...room.scroll}
          contentContainerStyle={{
            width: "100%",
            maxWidth: kind === "collection" ? 1000 : 720,
            alignSelf: "center",
            paddingHorizontal: 20,
            paddingTop: inset + room.top + (roomy ? 28 : 8),
            paddingBottom: Math.max(insets.bottom, 20) + (editor.picked ? 60 : 20),
          }}
        >
          {!!note?.cover && (
            <Cover
              file={note.cover}
              tall={roomy}
              onChange={readOnly ? undefined : () => void cover()}
              onRemove={() => void change({ cover: null })}
            />
          )}
          <PageProblems />
          {path.length > 0 && <Path path={path} />}
          {/* Another day takes the whole window, so the bar is only on the first page. */}
          {!!day && pane === "main" && <DayBar day={day} />}
          {!trashed && note?.template && (
            <Notice
              text="This is a template. New pages start as a copy of it."
              action={{ label: "Start a page", onPress: () => void copy(true) }}
            />
          )}
          {trashed && (
            <Notice
              text="This page is in Trash."
              action={{ label: "Put back", onPress: () => void changes.restore(id) }}
            />
          )}
          {!trashed && state === "waiting" && (
            <Notice text="Saved on this device. It is sent once nohmi can be reached." />
          )}
          {!trashed && (state === "gone" || state === "refused") && (
            <Notice text={problem ?? "This page can’t be saved."} alert />
          )}
          <View
            style={{
              flexDirection: "row",
              alignItems: "flex-start",
              justifyContent: "space-between",
              marginTop: 8,
              marginBottom: 14,
            }}
          >
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="Change icon and color"
              disabled={readOnly}
              onPress={() => setSheet("look")}
            >
              <NoteIcon page={look} size={54} />
            </Pressable>
            {web && (
              <View style={{ flexDirection: "row" }}>
                <RowActions label="Page actions" placement="header" actions={menu} />
                {pane === "beside" && <CloseBeside />}
              </View>
            )}
          </View>
          <Title
            value={title}
            kind={kind}
            size={roomy ? titleSizes.roomy : titleSizes.phone}
            autoFocus={fresh && !title && !editor.active && !readOnly}
            readOnly={readOnly}
            onChange={(next) => session.change({ title: next }, "title")}
            onReturn={() => (kind === "page" ? editor.start() : undefined)}
          />
          {(note?.editedBy === "agent" || hidden) && (
            <Text style={{ color: t.secondary, fontSize: 13, marginTop: 8 }}>
              {[
                hidden ? "Hidden from agents" : null,
                note?.editedBy === "agent"
                  ? `Edited by your agent ${relativeTime(note.updatedAt)}`
                  : null,
              ]
                .filter(Boolean)
                .join(" · ")}
            </Text>
          )}
          {!!note?.parentId && <ParentFields note={note} readOnly={readOnly} onChange={change} />}
          {fresh && unwritten && kind === "page" && <TemplateChoices start={start} />}
          <View style={{ height: 14 }} />
          {words && (
            <EditorBody
              session={session}
              editor={editor}
              records={records}
              readOnly={readOnly}
              tops={tops}
            />
          )}
          {kind === "collection" ? (
            <Collection id={id} page={note} readOnly={readOnly} onChange={change} />
          ) : (
            note && <Around note={note} />
          )}
        </KeyboardScrollView>
        {!readOnly && (editor.active || editor.picked) && (
          <View
            style={{
              paddingBottom: web || keyboard ? 0 : insets.bottom,
              backgroundColor: web ? "transparent" : t.surface,
            }}
          >
            <EditorLists editor={editor} pageId={id} />
            <EditorBar
              editor={editor}
              blockMenu={[
                {
                  id: "line",
                  items: lineActions.filter(({ destructive }) => !destructive).map(lineRow),
                },
                {
                  id: "delete",
                  items: lineActions.filter(({ destructive }) => destructive).map(lineRow),
                },
              ]}
            />
          </View>
        )}
      </KeyboardAvoidingPage>
      {/* A collection fills the margin itself. */}
      {kind !== "collection" && <Outline headings={headings} root={root} width={width} />}
      <LinkPreview root={root} />
      {sheet === "headings" && (
        <HeadingsSheet
          headings={headings}
          onPick={(id) =>
            goToHeading({
              id,
              root,
              tops: tops.current,
              // What lies over the top of the page must not cover the heading.
              scroll: (y) => scroll.current?.(y - inset - 12),
            })
          }
          onClose={() => setSheet(null)}
        />
      )}
      {sheet === "look" && (
        <NoteLookSheet
          page={look}
          onChange={async (next) => !!(await change(next))}
          onClose={() => setSheet(null)}
        />
      )}
      {sheet === "move" && (
        <MoveSheet
          page={{ id, parentId: note?.parentId ?? null }}
          onMove={(parentId) => void change({ parentId })}
          onClose={() => setSheet(null)}
        />
      )}
      {sheet === "history" && note && (
        <HistorySheet page={note} beforeRestore={session.save} onClose={() => setSheet(null)} />
      )}
      {sheet === "markdown" && (
        <MarkdownSheet
          source={editor.markdown()}
          blocks={blocks}
          now={() => session.read().blocks}
          onDone={(next) => session.change({ blocks: next })}
          onClose={() => setSheet(null)}
        />
      )}
      {picking && (
        <RecordPicker
          kind={picking}
          except={id}
          onPick={editor.record}
          onClose={() => {
            setPicking(null);
            editor.release();
          }}
        />
      )}
    </View>
  );
}
const escaped = (text: string) =>
  text.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");

/** The day before, the day after, and the way back to today. */
function DayBar({ day }: { day: string }) {
  const t = useTheme();
  const today = useToday();
  const go = (to: string) => leavePage(() => router.replace(dayHref(to)));
  const arrow = (label: string, direction: "left" | "right", to: string) => (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      onPress={() => go(to)}
      style={({ pressed }) => ({
        width: touchTarget,
        height: touchTarget,
        alignItems: "center",
        justifyContent: "center",
        opacity: pressed ? 0.5 : 1,
      })}
    >
      <Chevron direction={direction} />
    </Pressable>
  );
  const word = dayWord(day, today);
  return (
    <View
      style={{
        flexDirection: "row",
        alignItems: "center",
        marginLeft: -14,
        minHeight: touchTarget,
      }}
    >
      {arrow("Day before", "left", dayAfter(day, -1))}
      {arrow("Day after", "right", dayAfter(day, 1))}
      {word ? (
        <Text style={{ color: t.secondary, fontSize: 15, marginLeft: 4 }}>{word}</Text>
      ) : (
        <Pressable
          accessibilityRole="button"
          onPress={() => go(today)}
          hitSlop={12}
          style={({ pressed }) => ({ marginLeft: 4, opacity: pressed ? 0.6 : 1 })}
        >
          <Text style={{ color: t.ink, fontSize: 15, fontWeight: "600" }}>Today</Text>
        </Pressable>
      )}
    </View>
  );
}

/** The pages above this one. Each opens. */
function Path({ path }: { path: Note["path"] }) {
  const t = useTheme();
  return (
    <View
      role="navigation"
      aria-label="Where this page is"
      style={{ flexDirection: "row", flexWrap: "wrap", alignItems: "center" }}
    >
      {path.map((one, index) => (
        <View key={one.id} style={{ flexDirection: "row", alignItems: "center" }}>
          {index > 0 && <Text style={{ color: withAlpha(t.ink, 0.3), fontSize: 15 }}>/</Text>}
          <Pressable
            accessibilityRole="link"
            accessibilityLabel={`Open ${noteTitle(one)}`}
            onPress={() => openNote(one.id)}
            hitSlop={{ top: 10, bottom: 10 }}
            style={({ pressed }) => ({
              paddingVertical: 6,
              paddingRight: 8,
              paddingLeft: index ? 8 : 0,
              opacity: pressed ? 0.6 : 1,
            })}
          >
            <Text numberOfLines={1} style={{ color: t.secondary, fontSize: 15, maxWidth: 180 }}>
              {noteTitle(one)}
            </Text>
          </Pressable>
        </View>
      ))}
    </View>
  );
}

function Notice({
  text,
  alert = false,
  action,
}: {
  text: string;
  alert?: boolean;
  action?: { label: string; onPress: () => void };
}) {
  const t = useTheme();
  return (
    <View
      accessibilityRole={alert ? "alert" : undefined}
      accessibilityLiveRegion="polite"
      style={{
        flexDirection: "row",
        alignItems: "center",
        gap: 10,
        marginVertical: 8,
        paddingHorizontal: 14,
        paddingVertical: 10,
        borderRadius: 16,
        backgroundColor: t.surface,
      }}
    >
      {alert && <Icon name="attention" size={18} color={t.warning} />}
      <Text style={{ flex: 1, color: t.ink, fontSize: 15 }}>{text}</Text>
      {action && (
        <Pressable
          accessibilityRole="button"
          onPress={action.onPress}
          hitSlop={12}
          style={({ pressed }) => ({ opacity: pressed ? 0.6 : 1 })}
        >
          <Text style={{ color: t.ink, fontSize: 15, fontWeight: "600" }}>{action.label}</Text>
        </Pressable>
      )}
    </View>
  );
}

const titleSizes = {
  roomy: { fontSize: 42, lineHeight: 48, letterSpacing: -1.3 },
  phone: { fontSize: 36, lineHeight: 42, letterSpacing: -1 },
};
function Title({
  value,
  kind,
  size,
  autoFocus,
  readOnly,
  onChange,
  onReturn,
}: {
  value: string;
  kind: Note["kind"];
  size: (typeof titleSizes)[keyof typeof titleSizes];
  autoFocus: boolean;
  readOnly: boolean;
  onChange: (value: string) => void;
  onReturn: () => void;
}) {
  const t = useTheme();
  const field = useRef<TextInputInstance>(null);
  useFitHeight(field, value);
  // The closing page can take focus back on entry. Retire the retry as soon as
  // editing begins, even if the title is later cleared or the body loses focus.
  const pendingFocus = useRef(autoFocus);
  useLayoutEffect(() => {
    if (!autoFocus) pendingFocus.current = false;
    if (!pendingFocus.current) return;
    const timer = setTimeout(() => field.current?.focus(), 60);
    return () => clearTimeout(timer);
  }, [autoFocus]);
  return (
    <View style={{ minWidth: 0 }}>
      <TextInput
        ref={field}
        accessibilityLabel="Title"
        multiline
        scrollEnabled={false}
        submitBehavior="submit"
        editable={!readOnly}
        autoFocus={autoFocus}
        maxLength={300}
        maxFontSizeMultiplier={1.6}
        value={value}
        placeholder={kind === "collection" ? "Untitled collection" : "Untitled"}
        placeholderTextColor={withAlpha(t.ink, 0.28)}
        selectionColor={t.notes}
        returnKeyType="next"
        onSubmitEditing={onReturn}
        onChangeText={(text) => {
          // A title is one line. A browser's Return arrives as a new line in it.
          if (!text.includes("\n")) return onChange(text);
          onChange(text.replace(/\s*\n\s*/g, " ").trim());
          onReturn();
        }}
        style={[
          {
            color: t.ink,
            ...size,
            fontWeight: "700",
            padding: 0,
            paddingTop: 0,
          },
          Platform.OS === "web" &&
            ({ outlineWidth: 0, resize: "none", overflow: "hidden" } as object),
        ]}
      />
    </View>
  );
}

/** What this page keeps for the collection it is in. */
function ParentFields({
  note,
  readOnly,
  onChange,
}: {
  note: Note;
  readOnly: boolean;
  onChange: (input: UpdateNoteInput) => Promise<Note | null>;
}) {
  const collection = note.path.at(-1)?.kind === "collection" ? note.parentId : null;
  const { data } = useNoteFields(collection);
  if (!data) return null;
  return (
    <View pointerEvents={readOnly ? "none" : "auto"}>
      <PageFields
        fields={data.fields}
        values={note.properties}
        onChange={async (field, value) => !!(await onChange({ properties: { [field]: value } }))}
      />
    </View>
  );
}

/** Pages inside this one that its words don't already lead to, and pages that lead here. */
