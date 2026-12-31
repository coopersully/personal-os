import { type NoteBlock, noteLimits } from "@personal-os/domain";
import { useState } from "react";
import { Platform, Pressable, ScrollView, TextInput, View } from "react-native";
import { hairline } from "../../components/hairline";
import type { RowAction } from "../../components/row-action-button";
import { RowActions } from "../../components/row-actions";
import { touchTarget, useTheme, withAlpha } from "../../theme";
import { InlineText } from "./inline-text";

type TableBlock = Extract<NoteBlock, { type: "table" }>;

/** Three columns fit on a phone. More scroll sideways, and a browser keeps the first in place. */
const cellWidth = 108;
const actionsWidth = 40;
/** A small table on the page itself, with a line under each row. The first row names the columns. */
export function TableBlockView({
  block,
  disabled,
  actions,
  onChange,
}: {
  block: TableBlock;
  disabled: boolean;
  /** What every block offers, after what only a table does. */
  actions: readonly RowAction[];
  onChange: (rows: string[][]) => void;
}) {
  const t = useTheme();
  const [cell, setCell] = useState<{ row: number; column: number } | null>(null);
  const { rows } = block;
  const columns = rows[0]?.length ?? 1;
  const write = (text: string) =>
    onChange(
      rows.map((row, y) =>
        y === cell?.row ? row.map((old, x) => (x === cell.column ? text : old)) : row,
      ),
    );
  const change = (next: string[][]) => {
    setCell(null);
    onChange(next);
  };
  return (
    <View style={{ flex: 1, minWidth: 0 }}>
      <ScrollView
        horizontal
        showsHorizontalScrollIndicator={false}
        contentContainerStyle={{ flexGrow: 1 }}
      >
        <View role="table" style={{ flex: 1 }}>
          {rows.map((row, y) => (
            <View
              // biome-ignore lint/suspicious/noArrayIndexKey: a row has no name but its place.
              key={y}
              role="row"
              style={{
                flexDirection: "row",
                borderBottomWidth: hairline,
                borderBottomColor: withAlpha(t.ink, y ? 0.12 : 0.24),
              }}
            >
              {row.map((text, x) => {
                const open = cell?.row === y && cell.column === x;
                const style = {
                  color: y ? t.ink : t.secondary,
                  fontSize: y ? 16 : 14,
                  lineHeight: 22,
                  fontWeight: y ? ("400" as const) : ("600" as const),
                };
                return (
                  <Pressable
                    // biome-ignore lint/suspicious/noArrayIndexKey: a column has no name but its place.
                    key={x}
                    accessibilityLabel={`Row ${y + 1}, column ${x + 1}, ${text || "empty"}`}
                    disabled={disabled || open}
                    onPress={() => setCell({ row: y, column: x })}
                    style={[
                      {
                        flex: 1,
                        minWidth: cellWidth,
                        minHeight: touchTarget,
                        paddingLeft: x ? 6 : 0,
                        paddingRight: x < columns - 1 ? 6 : actionsWidth,
                        paddingVertical: 11,
                        borderRadius: open ? 8 : 0,
                        backgroundColor: open ? t.pressed : "transparent",
                      },
                      Platform.OS === "web" &&
                        !x &&
                        columns > 3 &&
                        ({
                          position: "sticky",
                          left: 0,
                          zIndex: 1,
                          backgroundColor: open ? t.pressed : t.canvas,
                        } as object),
                    ]}
                  >
                    {open ? (
                      <TextInput
                        autoFocus
                        accessibilityLabel={`Row ${y + 1}, column ${x + 1}`}
                        value={text}
                        maxLength={2000}
                        onChangeText={write}
                        onBlur={() =>
                          setCell((now) => (now?.row === y && now.column === x ? null : now))
                        }
                        // Return goes down a row, and Tab to the next cell.
                        onSubmitEditing={() => {
                          if (y + 1 < rows.length) setCell({ row: y + 1, column: x });
                          else setCell(null);
                        }}
                        onKeyPress={(event) => {
                          const { key, shiftKey } = event.nativeEvent as {
                            key: string;
                            shiftKey?: boolean;
                          };
                          if (key !== "Tab") return;
                          const next = y * columns + x + (shiftKey ? -1 : 1);
                          if (next < 0 || next >= rows.length * columns) return;
                          (event as { preventDefault?: () => void }).preventDefault?.();
                          setCell({ row: Math.floor(next / columns), column: next % columns });
                        }}
                        submitBehavior="submit"
                        style={[style, { padding: 0, outlineWidth: 0 }]}
                      />
                    ) : (
                      <InlineText source={text} style={style} />
                    )}
                  </Pressable>
                );
              })}
            </View>
          ))}
        </View>
      </ScrollView>
      {!disabled && (
        // Over the end of the first row. The last column leaves it room.
        <View style={{ position: "absolute", top: 0, right: 0, backgroundColor: t.canvas }}>
          <RowActions
            label="Table actions"
            placement="header"
            color={t.secondary}
            actions={[
              {
                id: "row",
                label: "Add row",
                icon: "add",
                disabled: rows.length >= noteLimits.tableRows,
                onPress: () => change([...rows, Array<string>(columns).fill("")]),
              },
              {
                id: "column",
                label: "Add column",
                icon: "add",
                disabled: columns >= noteLimits.tableColumns,
                onPress: () => change(rows.map((row) => [...row, ""])),
              },
              {
                id: "drop-row",
                label: "Delete last row",
                icon: "trash",
                destructive: true,
                disabled: rows.length < 2,
                onPress: () => change(rows.slice(0, -1)),
              },
              {
                id: "drop-column",
                label: "Delete last column",
                icon: "trash",
                destructive: true,
                disabled: columns < 2,
                onPress: () => change(rows.map((row) => row.slice(0, -1))),
              },
              ...actions,
            ]}
          />
        </View>
      )}
    </View>
  );
}
