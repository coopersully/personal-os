import type { NoteField, NoteSummary } from "@personal-os/domain";
import { useState } from "react";
import { Pressable, ScrollView, Text, View } from "react-native";
import { Dropdown } from "../../components/dropdown";
import { Icon } from "../../components/icons";
import { touchTarget, useTheme, withAlpha } from "../../theme";
import { Action } from "../tasks/ui";
import { useBoardDrag } from "./board-drag";
import { useNoteChanges } from "./data";
import { boardColumns, factsOf, labeledChoices } from "./field-logic";
import { NoteIcon } from "./look";
import { newNote, openNote, wantsBeside } from "./open";
import { noteTitle } from "./queries";

/** A column for each choice. A card moves with its menu, and with a mouse it is dragged too. */
export function CollectionBoard({
  collection,
  pages,
  field,
  fields,
  readOnly,
}: {
  collection: string;
  pages: readonly NoteSummary[];
  /** The one the columns come from. */
  field: NoteField;
  fields: readonly NoteField[];
  readOnly: boolean;
}) {
  const t = useTheme();
  const { update } = useNoteChanges();
  const [full, setFull] = useState<readonly string[]>([]);
  const columns = boardColumns(pages, field);
  const drag = useBoardDrag((page, column) => {
    const moved = pages.find(({ id }) => id === page);
    const value = column === none ? null : column;
    if (moved && (moved.properties[field.id] ?? null) !== value)
      void update(page, { properties: { [field.id]: value } });
  });
  const others = fields.filter(({ id }) => id !== field.id);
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
          {...drag.column(column.id ?? none)}
          style={{
            width: 252,
            borderRadius: 20,
            borderCurve: "continuous",
            backgroundColor:
              drag.over === (column.id ?? none) ? withAlpha(t.notes, 0.2) : t.surface,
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
          {column.pages
            .slice(0, full.includes(column.id ?? none) ? undefined : tall)
            .map((page) => (
              <BoardCard
                key={page.id}
                page={page}
                field={field}
                facts={factsOf(page, others)}
                grip={readOnly ? {} : drag.card(page.id)}
                readOnly={readOnly}
              />
            ))}
          {column.pages.length > tall && !full.includes(column.id ?? none) && (
            <Action
              label={`Show ${column.pages.length - tall} more`}
              onPress={() => setFull([...full, column.id ?? none])}
            />
          )}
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

/** The column of pages without a choice. */
const none = "none";
/** The cards a column starts with. */
const tall = 50;

function BoardCard({
  page,
  field,
  facts,
  grip,
  readOnly,
}: {
  page: NoteSummary;
  field: NoteField;
  facts: readonly string[];
  /** What dragging it takes. Nothing where it can't be dragged. */
  grip: object;
  readOnly: boolean;
}) {
  const t = useTheme();
  const { update } = useNoteChanges();
  const now = page.properties[field.id] ?? null;
  const groups = [
    {
      id: "column",
      title: "Move to",
      items: [...labeledChoices(field), { id: none, name: `No ${field.name.toLowerCase()}` }].map(
        ({ id, name }) => {
          const value = id === none ? null : id;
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
      {...grip}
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
        <View style={{ flex: 1, minWidth: 0 }}>
          <Text numberOfLines={3} style={{ color: t.ink, fontSize: 15, fontWeight: "500" }}>
            {noteTitle(page)}
          </Text>
          {facts.length > 0 && (
            <Text numberOfLines={1} style={{ color: t.secondary, fontSize: 13, marginTop: 1 }}>
              {facts.slice(0, 2).join(" · ")}
            </Text>
          )}
        </View>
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
