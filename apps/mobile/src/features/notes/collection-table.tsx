import type { NoteField, NoteLook, NoteSummary } from "@personal-os/domain";
import { Pressable, ScrollView, Text, View } from "react-native";
import { Icon } from "../../components/icons";
import { useTheme, withAlpha } from "../../theme";
import { useNoteChanges } from "./data";
import { valueWords } from "./field-logic";
import { FieldValue } from "./fields";
import { NoteIcon } from "./look";
import { openNote, wantsBeside } from "./open";
import { noteTitle } from "./queries";

const widths = { text: 200, url: 200, multi_select: 200, number: 110, checkbox: 90 } as Partial<
  Record<NoteField["type"], number>
>;
const row = 52;
const head = 40;

/**
 * Every page as a row, with values that are changed where they stand. The names hold still while
 * the rest scrolls sideways, so a row never loses its page.
 */
export function CollectionTable({
  pages,
  fields,
  look,
  narrow,
  readOnly,
  onSort,
}: {
  pages: readonly NoteSummary[];
  fields: readonly NoteField[];
  look: Pick<NoteLook, "sortBy" | "descending">;
  narrow: boolean;
  readOnly: boolean;
  /** Left out where the order can't be changed. */
  onSort?: ((change: Pick<NoteLook, "sortBy" | "descending">) => void) | undefined;
}) {
  const t = useTheme();
  const { update } = useNoteChanges();
  const line = { borderTopWidth: 1, borderTopColor: withAlpha(t.ink, 0.12) };
  const heading = (id: string, name: string, width: number, still = false) => {
    const sorted = look.sortBy === id;
    const words = (
      <Text
        numberOfLines={1}
        maxFontSizeMultiplier={1.4}
        style={{
          flexShrink: 1,
          color: sorted ? t.ink : t.secondary,
          fontSize: 13,
          fontWeight: "600",
        }}
      >
        {name}
      </Text>
    );
    const style = {
      width,
      height: head,
      flexDirection: "row",
      alignItems: "center",
      gap: 4,
      paddingHorizontal: still ? 0 : 12,
    } as const;
    if (!onSort || fields.some((field) => field.id === id && unordered(field)))
      return (
        <View key={id} style={style}>
          {words}
        </View>
      );
    const order = look.descending ? "last to first" : "first to last";
    return (
      <Pressable
        key={id}
        accessibilityRole="button"
        accessibilityLabel={`Sort by ${name}`}
        accessibilityValue={sorted ? { text: order } : undefined}
        onPress={() => onSort({ sortBy: id, descending: sorted && !look.descending })}
        style={({ pressed }) => ({ ...style, opacity: pressed ? 0.6 : 1 })}
      >
        {words}
        {sorted && (
          <Icon name={look.descending ? "arrowDown" : "arrowUp"} size={12} color={t.ink} />
        )}
      </Pressable>
    );
  };
  return (
    <View style={{ flexDirection: "row" }}>
      <View style={{ width: narrow ? 150 : 240 }}>
        {heading("title", "Name", narrow ? 150 : 240, true)}
        {pages.map((page) => (
          <Pressable
            key={page.id}
            accessibilityRole="button"
            accessibilityLabel={`Open ${noteTitle(page)}`}
            onPress={(event) => openNote(page.id, wantsBeside(event))}
            style={({ pressed }) => ({
              ...line,
              height: row,
              flexDirection: "row",
              alignItems: "center",
              gap: 10,
              paddingRight: 8,
              opacity: pressed ? 0.6 : 1,
            })}
          >
            <NoteIcon page={page} size={26} />
            <Text
              numberOfLines={narrow ? 2 : 1}
              maxFontSizeMultiplier={1.2}
              style={{ flex: 1, color: t.ink, fontSize: 15, fontWeight: "500" }}
            >
              {noteTitle(page)}
            </Text>
          </Pressable>
        ))}
      </View>
      <ScrollView horizontal style={{ flex: 1 }} contentContainerStyle={{ minWidth: "100%" }}>
        <View style={{ minWidth: "100%" }}>
          <View style={{ flexDirection: "row" }}>
            {fields.map((field) => heading(field.id, field.name, widths[field.type] ?? 150))}
          </View>
          {pages.map((page) => (
            <View
              key={page.id}
              role="group"
              aria-label={noteTitle(page)}
              style={{ ...line, height: row, flexDirection: "row" }}
            >
              {fields.map((field) => (
                <View
                  key={field.id}
                  style={{
                    width: widths[field.type] ?? 150,
                    paddingHorizontal: 12,
                    justifyContent: "center",
                  }}
                >
                  {readOnly ? (
                    <Text numberOfLines={1} style={{ color: t.ink, fontSize: 15 }}>
                      {valueWords(field, page.properties[field.id])}
                    </Text>
                  ) : (
                    <FieldValue
                      field={field}
                      value={page.properties[field.id]}
                      label={`${field.name} of ${noteTitle(page)}`}
                      empty=""
                      line
                      onChange={async (value) =>
                        !!(await update(page.id, { properties: { [field.id]: value } }))
                      }
                    />
                  )}
                </View>
              ))}
            </View>
          ))}
        </View>
      </ScrollView>
    </View>
  );
}
/** Several choices and addresses have no first or last. */
const unordered = ({ type }: NoteField) => type === "multi_select" || type === "url";
