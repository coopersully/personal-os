import { type NoteBlock, noteLimits } from "@personal-os/domain";
import { useState } from "react";
import { Pressable, ScrollView, StyleSheet, TextInput, View } from "react-native";
import type { RowAction } from "../../components/row-action-button";
import { RowActions } from "../../components/row-actions";
import { useTheme, withAlpha } from "../../theme";
import { InlineText } from "./inline-text";

type TableBlock = Extract<NoteBlock, { type: "table" }>;

/** A small table. Each cell is words; the first row names the columns. */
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
    <View style={{ flex: 1, flexDirection: "row", alignItems: "flex-start" }}>
      <ScrollView horizontal style={{ flex: 1 }} contentContainerStyle={{ flexGrow: 1 }}>
        <View
          role="table"
          style={{
            flex: 1,
            borderRadius: 14,
            borderCurve: "continuous",
            overflow: "hidden",
            backgroundColor: t.surface,
          }}
        >
          {rows.map((row, y) => (
            <View
              // biome-ignore lint/suspicious/noArrayIndexKey: a row has no name but its place.
              key={y}
              role="row"
              style={{
                flexDirection: "row",
                ...(y > 0 && {
                  borderTopWidth: StyleSheet.hairlineWidth * 2,
                  borderTopColor: withAlpha(t.ink, 0.08),
                }),
              }}
            >
              {row.map((text, x) => {
                const open = cell?.row === y && cell.column === x;
                const style = {
                  color: t.ink,
                  fontSize: 15,
                  lineHeight: 21,
                  fontWeight: y === 0 ? ("600" as const) : ("400" as const),
                };
                return (
                  <Pressable
                    // biome-ignore lint/suspicious/noArrayIndexKey: a column has no name but its place.
                    key={x}
                    accessibilityLabel={`Row ${y + 1}, column ${x + 1}, ${text || "empty"}`}
                    disabled={disabled || open}
                    onPress={() => setCell({ row: y, column: x })}
                    style={{
                      flex: 1,
                      minWidth: 120,
                      minHeight: 44,
                      paddingHorizontal: 12,
                      paddingVertical: 11,
                      borderLeftWidth: x ? 1 : 0,
                      borderLeftColor: withAlpha(t.ink, 0.08),
                      backgroundColor: open ? t.pressed : "transparent",
                    }}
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
        <RowActions
          label="Table actions"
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
      )}
    </View>
  );
}
