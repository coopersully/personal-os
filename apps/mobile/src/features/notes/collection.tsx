import type { Note, NoteField, NoteSummary, NoteView, UpdateNoteInput } from "@personal-os/domain";
import { useState } from "react";
import { Platform, Pressable, ScrollView, Text, useWindowDimensions, View } from "react-native";
import type { ToastId } from "../../components/action-toast";
import { Dropdown } from "../../components/dropdown";
import { Icon, type IconName } from "../../components/icons";
import { Placeholder } from "../../components/placeholder";
import { touchTarget, useTheme, withAlpha } from "../../theme";
import { RowGroup } from "../tasks/page-parts";
import { Action } from "../tasks/ui";
import { useNoteChanges } from "./data";
import { boardColumns, labeledChoices, sortPages, valueWords } from "./field-logic";
import { FieldsSheet } from "./fields";
import { NoteIcon } from "./look";
import { NoteRow } from "./note-rows";
import { newNote, openNote, wantsBeside } from "./open";
import { noteTitle, useNotes } from "./queries";

const layouts = [
  { id: "list", label: "List", icon: "views" },
  { id: "table", label: "Table", icon: "grid" },
  { id: "board", label: "Board", icon: "board" },
] as const satisfies readonly { id: NoteView["layout"]; label: string; icon: IconName }[];
const defaultView: NoteView = {
  layout: "list",
  groupBy: null,
  sortBy: "edited",
  descending: true,
};
type Change = (input: UpdateNoteInput, work?: ToastId) => Promise<Note | null>;

/** The pages in a collection, as a list, a table or a board. */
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
  // On an iPhone the four controls share one line.
  const narrow = useWindowDimensions().width < 480;
  const list = useNotes({ parentId: id, view: "all", limit: 500 }, page !== null);
  const fields = page?.fields ?? [];
  const view = page?.view ?? defaultView;
  const show = (change: Partial<NoteView>) => void onChange({ view: { ...view, ...change } });
  const pages = sortPages(list.data?.pages ?? [], view, fields);
  const choices = fields.filter(({ type }) => type === "select");
  const group = choices.find(({ id: one }) => one === view.groupBy) ?? choices[0];
  const layout = layouts.find((one) => one.id === view.layout) ?? layouts[0];
  const sorts = [
    { id: "edited", label: "Last edited", descending: true },
    { id: "created", label: "Newest", descending: true },
    { id: "title", label: "Name", descending: false },
    ...fields
      .filter(({ type }) => type !== "multi_select" && type !== "url")
      .map((field) => ({ id: field.id, label: field.name, descending: false })),
  ];
  const sort = sorts.find((one) => one.id === view.sortBy) ?? sorts[0];
  return (
    <View style={{ gap: 12, marginTop: 14 }}>
      {!readOnly && (
        <View style={{ flexDirection: "row", flexWrap: "wrap", alignItems: "center", gap: 8 }}>
          <Dropdown
            label={`Show as, ${layout.label}`}
            menuLabel="Show as"
            groups={[
              {
                id: "layout",
                items: layouts.map((one) => ({
                  ...one,
                  choice: "radio",
                  selected: one.id === layout.id,
                  onPress: () => show({ layout: one.id }),
                })),
              },
              ...(layout.id === "board" && choices.length > 1
                ? [
                    {
                      id: "group",
                      title: "Columns",
                      items: choices.map((field) => ({
                        id: field.id,
                        label: field.name,
                        choice: "radio" as const,
                        selected: field === group,
                        onPress: () => show({ groupBy: field.id }),
                      })),
                    },
                  ]
                : []),
            ]}
          >
            <Tool icon={layout.icon} label={layout.label} />
          </Dropdown>
          <Dropdown
            label={`Sort by, ${sort?.label}`}
            menuLabel="Sort by"
            groups={[
              {
                id: "sort",
                items: sorts.map((one) => ({
                  id: one.id,
                  label: one.label,
                  choice: "radio",
                  selected: one === sort,
                  onPress: () => show({ sortBy: one.id, descending: one.descending }),
                })),
              },
              {
                id: "order",
                items: [
                  {
                    id: "reverse",
                    label: "Reversed",
                    choice: "checkbox",
                    selected: view.descending !== sort?.descending,
                    onPress: () => show({ descending: !view.descending }),
                  },
                ],
              },
            ]}
          >
            <Tool icon="reorder" label={narrow ? "" : (sort?.label ?? "Sort")} />
          </Dropdown>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Fields"
            onPress={() => setEditing(true)}
          >
            <Tool icon="settings" label="Fields" />
          </Pressable>
          <View style={{ flex: 1 }} />
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="New page in this collection"
            onPress={async () => {
              // A collection has to exist before a page can be in it.
              if (page || (await onChange({ view }))) newNote({ parentId: id });
            }}
          >
            <Tool icon="add" label={narrow ? "" : "New"} main />
          </Pressable>
        </View>
      )}
      {page && list.isPending ? (
        <Placeholder label="Loading pages" />
      ) : page && !list.data ? (
        <Action label="Retry loading" onPress={() => void list.refetch()} />
      ) : layout.id === "board" && !group ? (
        <View style={{ gap: 4, paddingVertical: 12 }}>
          <Text style={{ color: t.secondary, fontSize: 16 }}>
            A board has one column for each choice, such as To read, Reading and Finished. Add a
            field with the type “One choice” to use it.
          </Text>
          {!readOnly && <Action label="Add a field" onPress={() => setEditing(true)} />}
        </View>
      ) : layout.id === "board" && group ? (
        <Board collection={id} pages={pages} field={group} readOnly={readOnly} />
      ) : !pages.length ? (
        <Text style={{ color: t.secondary, fontSize: 16, paddingVertical: 12 }}>
          {page?.trashedAt
            ? "Its pages are hidden while it is in Trash. Put it back to see them."
            : "No pages here yet."}
        </Text>
      ) : layout.id === "table" ? (
        <Table pages={pages} fields={fields} />
      ) : (
        <RowGroup plain>
          {pages.map((one) => (
            <NoteRow key={one.id} page={one} {...factsOf(one, fields)} />
          ))}
        </RowGroup>
      )}
      {!!list.data?.nextOffset && (
        <Text style={{ color: t.secondary, fontSize: 14 }}>
          Showing the first 500 pages. Search finds the rest.
        </Text>
      )}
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
/** A row shows the page's own facts when it has any. */
function factsOf(page: NoteSummary, fields: readonly NoteField[]) {
  const facts = fields
    .map((field) =>
      field.type === "checkbox"
        ? page.properties[field.id] === true
          ? field.name
          : ""
        : valueWords(field, page.properties[field.id]),
    )
    .filter(Boolean);
  return facts.length ? { detail: facts.slice(0, 4).join(" · ") } : {};
}

function Tool({ icon, label, main = false }: { icon: IconName; label: string; main?: boolean }) {
  const t = useTheme();
  const ink = main ? t.canvas : t.ink;
  return (
    <View
      style={{
        flexDirection: "row",
        alignItems: "center",
        gap: 6,
        minHeight: touchTarget,
        paddingHorizontal: label ? 13 : 11,
        borderRadius: touchTarget / 2,
        backgroundColor: main ? t.ink : t.surface,
      }}
    >
      <Icon name={icon} size={16} color={ink} />
      {!!label && (
        <Text maxFontSizeMultiplier={1.4} style={{ color: ink, fontSize: 15, fontWeight: "500" }}>
          {label}
        </Text>
      )}
    </View>
  );
}

const nameWidth = 220;
const cellWidth = 150;
/** Wide tables scroll sideways. A browser holds the names still, so a row never loses its page. */
function Table({ pages, fields }: { pages: readonly NoteSummary[]; fields: readonly NoteField[] }) {
  const t = useTheme();
  const line = withAlpha(t.ink, 0.12);
  const cell = { width: cellWidth, paddingHorizontal: 12, justifyContent: "center" } as const;
  const held =
    Platform.OS === "web" &&
    ({ position: "sticky", left: 0, zIndex: 1, backgroundColor: t.canvas } as object);
  return (
    <ScrollView horizontal style={{ flexGrow: 0 }} contentContainerStyle={{ minWidth: "100%" }}>
      <View style={{ minWidth: "100%" }}>
        <View style={{ flexDirection: "row", minHeight: 40 }}>
          <View style={[{ width: nameWidth, justifyContent: "center" }, held]}>
            <Text style={{ color: t.secondary, fontSize: 13, fontWeight: "600" }}>Name</Text>
          </View>
          {fields.map((field) => (
            <View key={field.id} style={cell}>
              <Text
                numberOfLines={1}
                style={{ color: t.secondary, fontSize: 13, fontWeight: "600" }}
              >
                {field.name}
              </Text>
            </View>
          ))}
        </View>
        {pages.map((page) => (
          <Pressable
            key={page.id}
            accessibilityRole="button"
            accessibilityLabel={`Open ${noteTitle(page)}`}
            accessibilityValue={{
              text: fields
                .map((field) => [field.name, valueWords(field, page.properties[field.id])])
                .filter(([, words]) => words)
                .map((pair) => pair.join(" "))
                .join(", "),
            }}
            onPress={(event) => openNote(page.id, wantsBeside(event))}
            style={({ pressed }) => ({
              flexDirection: "row",
              minHeight: 48,
              borderTopWidth: 1,
              borderTopColor: line,
              opacity: pressed ? 0.6 : 1,
            })}
          >
            <View
              style={[
                {
                  width: nameWidth,
                  paddingRight: 8,
                  flexDirection: "row",
                  alignItems: "center",
                  gap: 10,
                },
                held,
              ]}
            >
              <NoteIcon page={page} size={26} />
              <Text
                numberOfLines={2}
                style={{ flex: 1, color: t.ink, fontSize: 15, fontWeight: "500" }}
              >
                {noteTitle(page)}
              </Text>
            </View>
            {fields.map((field) => (
              <View key={field.id} style={cell}>
                <Text numberOfLines={2} style={{ color: t.ink, fontSize: 15 }}>
                  {valueWords(field, page.properties[field.id])}
                </Text>
              </View>
            ))}
          </Pressable>
        ))}
      </View>
    </ScrollView>
  );
}

function Board({
  collection,
  pages,
  field,
  readOnly,
}: {
  collection: string;
  pages: readonly NoteSummary[];
  field: NoteField;
  readOnly: boolean;
}) {
  const t = useTheme();
  const columns = boardColumns(pages, field);
  return (
    <ScrollView
      horizontal
      showsHorizontalScrollIndicator={false}
      contentContainerStyle={{ gap: 12, alignItems: "flex-start", paddingBottom: 8 }}
    >
      {columns.map((column) => (
        <View
          key={column.id ?? "none"}
          role="group"
          aria-label={column.name}
          style={{
            width: 252,
            borderRadius: 20,
            borderCurve: "continuous",
            backgroundColor: t.surface,
            padding: 10,
            gap: 8,
          }}
        >
          <View style={{ flexDirection: "row", gap: 8, paddingHorizontal: 6, paddingTop: 4 }}>
            <Text
              numberOfLines={1}
              style={{ flexShrink: 1, color: t.ink, fontSize: 15, fontWeight: "600" }}
            >
              {column.name}
            </Text>
            <Text style={{ color: t.secondary, fontSize: 15 }}>
              {column.pages.length.toLocaleString("en-US")}
            </Text>
          </View>
          {column.pages.map((page) => (
            <BoardCard key={page.id} page={page} field={field} readOnly={readOnly} />
          ))}
          {!readOnly && (
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={`New page in ${column.name}`}
              onPress={() =>
                newNote({
                  parentId: collection,
                  ...(column.id && { value: { field: field.id, option: column.id } }),
                })
              }
              style={({ pressed }) => ({
                minHeight: touchTarget,
                flexDirection: "row",
                alignItems: "center",
                gap: 8,
                paddingHorizontal: 6,
                opacity: pressed ? 0.6 : 1,
              })}
            >
              <Icon name="add" size={16} color={t.secondary} />
              <Text style={{ color: t.secondary, fontSize: 15 }}>New</Text>
            </Pressable>
          )}
        </View>
      ))}
    </ScrollView>
  );
}

function BoardCard({
  page,
  field,
  readOnly,
}: {
  page: NoteSummary;
  field: NoteField;
  readOnly: boolean;
}) {
  const t = useTheme();
  const { update } = useNoteChanges();
  const now = page.properties[field.id] ?? null;
  const groups = [
    {
      id: "column",
      title: "Move to",
      items: [...labeledChoices(field), { id: "none", name: `No ${field.name.toLowerCase()}` }].map(
        ({ id, name }) => {
          const value = id === "none" ? null : id;
          return {
            id,
            label: name,
            choice: "radio" as const,
            selected: value === now,
            onPress: () => {
              if (value !== now) void update(page.id, { properties: { [field.id]: value } });
            },
          };
        },
      ),
    },
  ];
  return (
    <View
      style={{
        flexDirection: "row",
        alignItems: "center",
        borderRadius: 14,
        borderCurve: "continuous",
        backgroundColor: t.canvas,
      }}
    >
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={`Open ${noteTitle(page)}`}
        onPress={(event) => openNote(page.id, wantsBeside(event))}
        style={({ pressed }) => ({
          flex: 1,
          minHeight: 48,
          paddingVertical: 10,
          paddingLeft: 12,
          flexDirection: "row",
          alignItems: "center",
          gap: 10,
          opacity: pressed ? 0.6 : 1,
        })}
      >
        <NoteIcon page={page} size={26} />
        <Text numberOfLines={3} style={{ flex: 1, color: t.ink, fontSize: 15, fontWeight: "500" }}>
          {noteTitle(page)}
        </Text>
      </Pressable>
      {!readOnly && (
        <Dropdown
          label={`Move ${noteTitle(page)}`}
          menuLabel="Move to"
          groups={groups}
          style={{
            width: touchTarget,
            minHeight: touchTarget,
            alignItems: "center",
            justifyContent: "center",
          }}
        >
          <Icon name="more" size={18} color={t.secondary} />
        </Dropdown>
      )}
    </View>
  );
}
