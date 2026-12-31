import {
  filterNotePages,
  mainTab,
  type Note,
  type NoteField,
  type NoteLayout,
  type NoteLook,
  type NoteSummary,
  type NoteTab,
  noteLayouts,
  type UpdateNoteInput,
} from "@personal-os/domain";
import { useQuery } from "@tanstack/react-query";
import { useState } from "react";
import { Pressable, ScrollView, Text, TextInput, View } from "react-native";
import { confirmWithUndo, type ToastId } from "../../components/action-toast";
import { Chevron } from "../../components/chevron";
import { Dropdown, type DropdownGroup } from "../../components/dropdown";
import { Icon, type IconName } from "../../components/icons";
import { Placeholder } from "../../components/placeholder";
import { touchTarget, useTheme, withAlpha } from "../../theme";
import { useAuth } from "../auth/context";
import { RowGroup } from "../tasks/page-parts";
import { Action } from "../tasks/ui";
import { afterMenu } from "./after-menu";
import { CollectionBoard } from "./collection-board";
import { CollectionCalendar } from "./collection-calendar";
import { CollectionShelf } from "./collection-shelf";
import { CollectionTable } from "./collection-table";
import { useDayOf, useToday } from "./days";
import { factsOf, sortPages } from "./field-logic";
import { FieldsSheet } from "./fields";
import { useFilters } from "./filters";
import { NoteIcon } from "./look";
import { NoteRow } from "./note-rows";
import { newNote, openNote, wantsBeside } from "./open";
import { keepTab, readTab } from "./places";
import { noteTitle, pageKey, useCollectionPages, useNotes } from "./queries";
import { useSettled } from "./use-settled";
import { useViewChanges } from "./view-changes";
import {
  addTab,
  changeTab,
  dateFields,
  holdsWords,
  layouts,
  newTab,
  removeTab,
  returnTab,
  tabsOf,
} from "./view-logic";

type Change = (input: UpdateNoteInput, work?: ToastId) => Promise<Note | null>;

/** The pages in a collection, in the saved view that is open here. */
export function Collection({
  id,
  page,
  readOnly = false,
  onChange,
}: {
  id: string;
  /** Null until the collection has been saved for the first time. */
  page: Note | null;
  readOnly?: boolean;
  onChange: Change;
}) {
  const t = useTheme();
  const [editing, setEditing] = useState(false);
  const [typed, setTyped] = useState("");
  const [open, setOpen] = useState(() => readTab(id) ?? mainTab);
  const [wide, setWide] = useState(0);
  const narrow = wide > 0 && wide < 480;
  const fields = page?.fields ?? [];
  const views = useViewChanges(id, page, onChange);
  const tabs = tabsOf(views.view);
  const tab = tabs.find((one) => one.id === open) ?? (tabs[0] as NoteTab);
  const look = (change: Partial<NoteTab>) =>
    void views.change((view) => changeTab(view, tab.id, change));
  const filter = useFilters({
    key: tab.id,
    filters: tab.filters,
    fields,
    onChange: (filters) => look({ filters }),
  });
  const go = (to: string) => {
    setOpen(to);
    keepTab(id, to);
  };
  return (
    <View
      style={{ gap: 12, marginTop: 14 }}
      onLayout={({ nativeEvent }) => setWide(nativeEvent.layout.width)}
    >
      <Tabs
        tabs={tabs}
        open={tab.id}
        fields={fields}
        readOnly={readOnly}
        onOpen={go}
        onLook={look}
        onAdd={(layout) => {
          const made = newTab(layout);
          void views.change((view) => addTab(view, made));
          go(made.id);
        }}
        onRemove={async () => {
          const at = tabs.indexOf(tab);
          const heir = tabs[1]?.id ?? "";
          go(mainTab);
          if (!(await views.change((view) => removeTab(view, tab.id)))) return;
          confirmWithUndo(
            `${tab.name} removed`,
            {},
            {
              revert: async () => {
                const back = await views.change((view) => returnTab(view, tab, at, heir));
                if (back) go(tab.id);
                return back ? "undone" : "failed";
              },
              current: () => true,
            },
          );
        }}
      />
      <View style={{ flexDirection: "row", flexWrap: "wrap", alignItems: "center", gap: 8 }}>
        <View
          style={{
            flexDirection: "row",
            alignItems: "center",
            gap: 7,
            height: 34,
            borderRadius: 17,
            paddingHorizontal: 12,
            backgroundColor: t.surface,
          }}
        >
          <Icon name="search" size={14} color={t.secondary} />
          <TextInput
            accessibilityLabel="Find in this collection"
            placeholder="Find"
            placeholderTextColor={t.secondary}
            value={typed}
            maxLength={200}
            onChangeText={setTyped}
            style={{ width: narrow ? 72 : 130, height: 34, padding: 0, color: t.ink, fontSize: 14 }}
          />
        </View>
        {!readOnly && (
          <>
            {!narrow && filter.chips}
            {filter.button}
            {tab.layout !== "calendar" && (
              <Sort tab={tab} fields={fields} narrow={narrow} onLook={look} />
            )}
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="Fields"
              onPress={() => setEditing(true)}
              style={({ pressed }) => ({ opacity: pressed ? 0.6 : 1 })}
            >
              <Quiet icon="settings" label={narrow ? null : "Fields"} />
            </Pressable>
            <View style={{ flex: 1 }} />
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="New page in this collection"
              onPress={async () => {
                // A collection has to exist before a page can be in it.
                if (page || (await views.change((view) => changeTab(view, mainTab, {}))))
                  newNote({ parentId: id });
              }}
              style={({ pressed }) => ({
                flexDirection: "row",
                alignItems: "center",
                gap: 6,
                height: 38,
                minWidth: 38,
                justifyContent: "center",
                paddingHorizontal: narrow ? 0 : 15,
                borderRadius: 19,
                backgroundColor: t.ink,
                opacity: pressed ? 0.7 : 1,
              })}
            >
              <Icon name="add" size={15} color={t.canvas} />
              {!narrow && (
                <Text
                  maxFontSizeMultiplier={1.4}
                  style={{ color: t.canvas, fontSize: 15, fontWeight: "600" }}
                >
                  New
                </Text>
              )}
            </Pressable>
            {narrow && filter.chips}
          </>
        )}
      </View>
      <CollectionPages
        id={id}
        page={page}
        look={tab}
        typed={typed}
        width={wide}
        readOnly={readOnly}
        onSort={readOnly ? undefined : look}
        onFields={() => setEditing(true)}
      />
      {editing && (
        <FieldsSheet
          fields={fields}
          onSave={async (next, work) => !!(await onChange({ fields: next }, work))}
          onClose={() => setEditing(false)}
        />
      )}
    </View>
  );
}

/** The saved views, by name. The open one has its own menu. */
function Tabs({
  tabs,
  open,
  fields,
  readOnly,
  onOpen,
  onLook,
  onAdd,
  onRemove,
}: {
  tabs: readonly NoteTab[];
  open: string;
  fields: readonly NoteField[];
  readOnly: boolean;
  onOpen: (id: string) => void;
  onLook: (change: Partial<NoteTab>) => void;
  onAdd: (layout: NoteLayout) => void;
  onRemove: () => void;
}) {
  const t = useTheme();
  const [naming, setNaming] = useState<string | null>(null);
  const layoutItems = (pick: (layout: NoteLayout) => void, now?: NoteLayout) =>
    noteLayouts.map((layout) => ({
      id: layout,
      ...layouts[layout],
      ...(now && { choice: "radio" as const, selected: layout === now }),
      onPress: () => pick(layout),
    }));
  const menu = (tab: NoteTab): DropdownGroup[] => {
    const choices = fields.filter(({ type }) => type === "select");
    const dates = dateFields(fields);
    const by = (items: readonly NoteField[], chosen: string | null, key: "groupBy" | "dateBy") =>
      items.map((field, at) => ({
        id: field.id,
        label: field.name,
        choice: "radio" as const,
        selected: chosen === field.id || (!items.some(({ id }) => id === chosen) && !at),
        onPress: () => onLook({ [key]: field.id }),
      }));
    return [
      { id: "layout", items: layoutItems((layout) => onLook({ layout }), tab.layout) },
      ...(tab.layout === "board" && choices.length > 1
        ? [{ id: "group", title: "Columns", items: by(choices, tab.groupBy, "groupBy") }]
        : []),
      ...(tab.layout === "calendar"
        ? [{ id: "date", title: "Date", items: by(dates, tab.dateBy, "dateBy") }]
        : []),
      {
        id: "view",
        items: [
          {
            id: "name",
            label: "Rename",
            icon: "edit",
            onPress: () => afterMenu(() => setNaming(tab.name)),
          },
          ...(tabs.length > 1
            ? [
                {
                  id: "remove",
                  label: "Remove view",
                  icon: "trash" as const,
                  destructive: true,
                  onPress: onRemove,
                },
              ]
            : []),
        ],
      },
    ];
  };
  const keepName = () => {
    const name = naming?.trim();
    setNaming(null);
    if (name && name !== tabs.find(({ id }) => id === open)?.name) onLook({ name });
  };
  return (
    <ScrollView
      horizontal
      showsHorizontalScrollIndicator={false}
      style={{ flexGrow: 0, borderBottomWidth: 1, borderBottomColor: withAlpha(t.ink, 0.12) }}
      contentContainerStyle={{ alignItems: "center", gap: 22 }}
    >
      <View role="tablist" aria-label="Views" style={{ flexDirection: "row", gap: 22 }}>
        {tabs.map((tab) => {
          const on = tab.id === open;
          const face = (
            <>
              <Icon
                name={layouts[tab.layout].icon}
                size={16}
                color={on ? t.ink : t.secondary}
                filled={on}
              />
              {on && naming !== null ? (
                <TextInput
                  autoFocus
                  selectTextOnFocus
                  accessibilityLabel="Name of this view"
                  value={naming}
                  maxLength={40}
                  returnKeyType="done"
                  onChangeText={setNaming}
                  onSubmitEditing={keepName}
                  onBlur={keepName}
                  style={{ width: 130, padding: 0, color: t.ink, fontSize: 15, fontWeight: "600" }}
                />
              ) : (
                <Text
                  numberOfLines={1}
                  maxFontSizeMultiplier={1.5}
                  style={{
                    maxWidth: 200,
                    color: on ? t.ink : t.secondary,
                    fontSize: 15,
                    fontWeight: on ? "600" : "500",
                  }}
                >
                  {tab.name}
                </Text>
              )}
            </>
          );
          const row = {
            height: touchTarget,
            flexDirection: "row",
            alignItems: "center",
            gap: 7,
          } as const;
          return (
            <View
              key={tab.id}
              style={{
                flexDirection: "row",
                borderBottomWidth: 2,
                borderBottomColor: on ? t.notes : "transparent",
              }}
            >
              {on && naming !== null ? (
                <View style={row}>{face}</View>
              ) : (
                <Pressable
                  accessibilityRole="tab"
                  accessibilityLabel={tab.name}
                  accessibilityState={{ selected: on }}
                  aria-selected={on}
                  onPress={() => onOpen(tab.id)}
                  style={({ pressed }) => ({ ...row, opacity: pressed ? 0.6 : 1 })}
                >
                  {face}
                </Pressable>
              )}
              {on && !readOnly && naming === null && (
                <Dropdown
                  label={`Change the view ${tab.name}`}
                  menuLabel="View"
                  groups={menu(tab)}
                  style={{
                    height: touchTarget,
                    width: 28,
                    alignItems: "center",
                    justifyContent: "center",
                  }}
                >
                  <Chevron direction="down" size="text" />
                </Dropdown>
              )}
            </View>
          );
        })}
      </View>
      {!readOnly && tabs.length < 13 && (
        <Dropdown
          label="New view"
          menuLabel="New view"
          groups={[{ id: "layouts", items: layoutItems(onAdd) }]}
          style={{ width: 34, height: touchTarget, alignItems: "center", justifyContent: "center" }}
        >
          <Icon name="add" size={16} color={t.secondary} />
        </Dropdown>
      )}
    </ScrollView>
  );
}

function Sort({
  tab,
  fields,
  narrow,
  onLook,
}: {
  tab: NoteTab;
  fields: readonly NoteField[];
  narrow: boolean;
  onLook: (change: Partial<NoteTab>) => void;
}) {
  const sorts = [
    { id: "edited", label: "Last edited", descending: true },
    { id: "created", label: "Newest", descending: true },
    { id: "title", label: "Name", descending: false },
    ...fields
      .filter(({ type }) => type !== "multi_select" && type !== "url")
      .map((field) => ({ id: field.id, label: field.name, descending: false })),
  ];
  const sort = sorts.find(({ id }) => id === tab.sortBy) ?? (sorts[0] as (typeof sorts)[number]);
  return (
    <Dropdown
      label={`Sort by, ${sort.label}`}
      menuLabel="Sort by"
      groups={[
        {
          id: "sort",
          items: sorts.map((one) => ({
            id: one.id,
            label: one.label,
            choice: "radio",
            selected: one === sort,
            onPress: () => onLook({ sortBy: one.id, descending: one.descending }),
          })),
        },
        {
          id: "order",
          items: [
            {
              id: "reverse",
              label: "Reversed",
              choice: "checkbox",
              selected: tab.descending !== sort.descending,
              onPress: () => onLook({ descending: !tab.descending }),
            },
          ],
        },
      ]}
    >
      <Quiet icon="reorder" label={narrow ? null : sort.label} />
    </Dropdown>
  );
}

/** A tool beside the search field. On a phone some show only their picture. */
function Quiet({ icon, label }: { icon: IconName; label: string | null }) {
  const t = useTheme();
  return (
    <View
      style={{
        flexDirection: "row",
        alignItems: "center",
        justifyContent: "center",
        gap: 6,
        height: touchTarget,
        minWidth: 36,
        paddingHorizontal: 6,
      }}
    >
      <Icon name={icon} size={label ? 14 : 17} color={t.secondary} />
      {label && (
        <Text
          maxFontSizeMultiplier={1.4}
          style={{ color: t.secondary, fontSize: 14, fontWeight: "500" }}
        >
          {label}
        </Text>
      )}
    </View>
  );
}

/** How many pages are drawn at a time. Hundreds of editable rows at once would slow typing down. */
const step = 100;

/** A collection's pages the way one view draws them. */
function CollectionPages({
  id,
  page,
  look,
  typed = "",
  width,
  most,
  readOnly,
  onSort,
  onFields,
}: {
  id: string;
  page: Note | null;
  look: NoteLook;
  typed?: string;
  width: number;
  /** Shows no more than this in a list, a table or a shelf. */
  most?: number;
  readOnly: boolean;
  onSort?: ((change: Pick<NoteLook, "sortBy" | "descending">) => void) | undefined;
  onFields?: () => void;
}) {
  const t = useTheme();
  const today = useToday();
  const dayOf = useDayOf();
  const list = useCollectionPages(id, page !== null);
  const query = useSettled(typed);
  // Titles and values are matched here. The words inside a page are only on the server.
  const inside = useNotes({ parentId: id, view: "all", q: query, limit: 500 }, !!query && !!page);
  const fields = page?.fields ?? [];
  const words = typed.trim();
  // What is shown until the answer is there belongs to other words.
  const answer = query && query === words && !inside.isPlaceholderData ? inside.data : undefined;
  const found = new Set(answer?.pages.map((one) => one.id));
  const loaded = list.data?.pages ?? [];
  const known = new Set(loaded.map((one) => one.id));
  // A very large collection is not loaded whole, and Find looks through the rest of it too.
  const all = [...loaded, ...(answer?.pages.filter((one) => !known.has(one.id)) ?? [])];
  const passed = filterNotePages(all, look.filters, fields, { today, dayOf }).filter(
    (one) => !words || found.has(one.id) || holdsWords(one, fields, words),
  );
  const sorted = sortPages(passed, look, fields);
  const [seen, setSeen] = useState(step);
  const pages = sorted.slice(0, most ?? seen);
  const narrow = width > 0 && width < 480;
  if (page && list.isPending) return <Placeholder label="Loading pages" />;
  if (page && !list.data)
    return <Action label="Retry loading" onPress={() => void list.refetch()} />;
  const choices = fields.filter(({ type }) => type === "select");
  const group = choices.find((field) => field.id === look.groupBy) ?? choices[0];
  const dates = dateFields(fields);
  const date = dates.find((field) => field.id === look.dateBy) ?? (dates[0] as NoteField);
  const say = (text: string) => (
    <Text style={{ color: t.secondary, fontSize: 16, paddingVertical: 12 }}>{text}</Text>
  );
  const body = () => {
    if (look.layout === "board" && !group)
      return (
        <View style={{ gap: 4 }}>
          {say(
            "A board has one column for each choice, such as To read, Reading and Finished. Add a field with the type “One choice” to use it.",
          )}
          {!readOnly && onFields && <Action label="Add a field" onPress={onFields} />}
        </View>
      );
    if (!pages.length && page?.trashedAt)
      return say("Its pages are hidden while it is in Trash. Put it back to see them.");
    if (!pages.length && words && !answer)
      return inside.isError ? (
        <Action label="Search again" onPress={() => void inside.refetch()} />
      ) : null;
    if (!pages.length && loaded.length)
      return say(words ? "No page here has those words." : "No page passes these filters.");
    if (look.layout === "board" && group)
      return (
        <CollectionBoard
          collection={id}
          pages={sorted}
          field={group}
          fields={fields}
          readOnly={readOnly}
        />
      );
    if (look.layout === "calendar")
      return (
        <CollectionCalendar
          collection={id}
          pages={sorted}
          field={date}
          narrow={narrow}
          readOnly={readOnly}
        />
      );
    if (!pages.length) return say("No pages here yet.");
    if (look.layout === "table")
      return (
        <CollectionTable
          pages={pages}
          fields={fields}
          look={look}
          narrow={narrow}
          readOnly={readOnly}
          onSort={onSort}
        />
      );
    if (look.layout === "shelf")
      return <CollectionShelf pages={pages} fields={fields} width={width} />;
    return (
      <RowGroup plain>
        {pages.map((one) => (
          <NoteRow key={one.id} page={one} {...rowFacts(one, fields)} />
        ))}
      </RowGroup>
    );
  };
  return (
    <>
      {body()}
      {sorted.length > pages.length && look.layout !== "board" && look.layout !== "calendar" && (
        <Action
          label={
            most === undefined
              ? `Show ${Math.min(step, sorted.length - pages.length)} more`
              : `Show all ${sorted.length.toLocaleString("en-US")}`
          }
          onPress={() => (most === undefined ? setSeen(seen + step) : openNote(id))}
        />
      )}
      {list.data?.more && (
        <Text style={{ color: t.secondary, fontSize: 14 }}>
          Showing the first 2,000 pages. Find looks through all of them.
        </Text>
      )}
    </>
  );
}
/** A row shows the page's own facts when it has any. */
function rowFacts(page: NoteSummary, fields: readonly NoteField[]) {
  const facts = factsOf(page, fields);
  return facts.length ? { detail: facts.slice(0, 4).join(" · ") } : {};
}

/** A collection's pages on another page, in one of its saved views. */
export function CollectionOnPage({
  id,
  name,
  show,
  readOnly,
  onShow,
}: {
  id: string;
  /** What it is called, for as long as it can't be read. */
  name: string;
  show: string;
  readOnly: boolean;
  onShow: (view: string) => void;
}) {
  const t = useTheme();
  const api = useAuth().session.api();
  const [width, setWidth] = useState(0);
  const {
    data: page,
    isPending,
    refetch,
  } = useQuery({
    queryKey: pageKey(id),
    queryFn: () => api.getNote(id),
    // The row with its name still opens it.
    meta: { scopedReadFeedback: true },
  });
  const tabs = tabsOf(page?.view);
  const tab = tabs.find((one) => one.id === show) ?? (tabs[0] as NoteTab);
  return (
    <View
      role="group"
      aria-label={page ? noteTitle(page) : name || "Collection"}
      onLayout={({ nativeEvent }) => setWidth(nativeEvent.layout.width)}
      style={{ flex: 1, minWidth: 0, gap: 8, paddingVertical: 12 }}
    >
      {!page && (
        <>
          <Text style={{ color: t.ink, fontSize: 18, fontWeight: "600" }}>{name}</Text>
          {isPending ? (
            <Placeholder label="Loading pages" />
          ) : (
            <Action label="Retry loading" onPress={() => void refetch()} />
          )}
        </>
      )}
      {page && (
        <View style={{ flexDirection: "row", alignItems: "center", gap: 10 }}>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={`Open ${noteTitle(page)}`}
            onPress={(event) => openNote(id, wantsBeside(event))}
            style={({ pressed }) => ({
              flexShrink: 1,
              minHeight: touchTarget,
              flexDirection: "row",
              alignItems: "center",
              gap: 10,
              opacity: pressed ? 0.6 : 1,
            })}
          >
            <NoteIcon page={page} size={28} />
            <Text
              numberOfLines={1}
              style={{ flexShrink: 1, color: t.ink, fontSize: 18, fontWeight: "600" }}
            >
              {noteTitle(page)}
            </Text>
          </Pressable>
          {tabs.length > 1 && !readOnly && (
            <Dropdown
              label={`View, ${tab.name}`}
              menuLabel="View"
              groups={[
                {
                  id: "views",
                  items: tabs.map((one) => ({
                    id: one.id,
                    label: one.name,
                    icon: layouts[one.layout].icon,
                    choice: "radio",
                    selected: one === tab,
                    onPress: () => onShow(one.id),
                  })),
                },
              ]}
            >
              <Quiet icon={layouts[tab.layout].icon} label={tab.name} />
            </Dropdown>
          )}
        </View>
      )}
      {page && (
        <CollectionPages
          id={id}
          page={page}
          look={tab}
          width={width}
          most={20}
          readOnly={readOnly}
        />
      )}
    </View>
  );
}
