import type { NoteSummary } from "@personal-os/domain";
import { useEffect, useMemo, useRef, useState } from "react";
import {
  Pressable,
  ScrollView,
  Text,
  TextInput,
  type TextInputInstance,
  useWindowDimensions,
  View,
} from "react-native";
import { DropdownSurface } from "../../components/dropdown";
import { Icon } from "../../components/icons";
import { Modal } from "../../components/modal";
import { useTheme, withAlpha } from "../../theme";
import { leavePage } from "../shell/leave-page";
import { usePageCommands } from "./commands";
import { type Command, type GoToRow, goToGroups } from "./go-to-logic";
import { NoteIcon } from "./look";
import { newNote, openNote } from "./open";
import { noteTitle, useNotes } from "./queries";
import { drawnKeys, isApple } from "./shortcuts";
import { useSettled } from "./use-settled";

const shown = 8;
const listId = "notes-go-to";
const rowId = (at: number) => `${listId}-${at}`;
const nameOf = (row: GoToRow) =>
  "page" in row
    ? noteTitle(row.page)
    : "command" in row
      ? row.command.label
      : `New page “${row.title}”`;

/** ⌘K: every page and everything that can be done here, one line of typing away. */
export function GoTo({ commands, onClose }: { commands: readonly Command[]; onClose: () => void }) {
  const t = useTheme();
  const { height } = useWindowDimensions();
  const [typed, setTyped] = useState("");
  const [at, setAt] = useState(0);
  const field = useRef<TextInputInstance>(null);
  const asked = typed.replace(/^\s*>.*/, "").trim();
  const q = useSettled(asked);
  const here = usePageCommands();
  const { data, isPlaceholderData, error } = useNotes({
    view: "recent",
    limit: shown + 1,
    ...(q && { q }),
  });
  const ready = q === asked && (!!error || (!!data && !isPlaceholderData));
  const groups = useMemo(() => {
    const pages = (data?.pages ?? [])
      .filter(({ id }) => id !== here?.id)
      .slice(0, typed.trim() ? shown : 5);
    const own = (here?.actions ?? []).map(
      ({ id, label, icon, onPress, destructive }): Command => ({
        id: `page:${id}`,
        label,
        icon: icon ?? "more",
        words: "this page",
        ...(id === "move" && { keys: "⇧⌘P" }),
        ...(destructive && { destructive }),
        run: onPress,
      }),
    );
    return goToGroups(typed, pages, [...commands, ...own], ready);
  }, [typed, data, commands, here, ready]);
  const rows = groups.flatMap((group) => group.rows);
  const chosen = Math.min(at, Math.max(0, rows.length - 1));
  const waiting = useRef<{ beside: boolean } | null>(null);
  const run = (row: GoToRow | undefined, beside = false) => {
    if (!row && ready) return;
    // Return right after typing waits for the pages with that name.
    if (!ready) {
      waiting.current = { beside };
      return;
    }
    if (!row) return;
    onClose();
    if ("page" in row) {
      const { id } = row.page;
      if (beside) openNote(id, true);
      else leavePage(() => openNote(id));
    } else if ("command" in row) row.command.run();
    else leavePage(() => newNote({ title: row.title }));
  };
  const latest = useRef(run);
  latest.current = run;
  const [first] = rows;
  useEffect(() => {
    if (!ready || !waiting.current) return;
    const { beside } = waiting.current;
    waiting.current = null;
    latest.current(first, beside);
  }, [ready, first]);
  const onKeyPress = (event: { preventDefault?: () => void; nativeEvent: { key: string } }) => {
    const { key, isComposing } = event.nativeEvent as KeyboardEvent;
    if (isComposing) return;
    const by = key === "ArrowDown" ? 1 : key === "ArrowUp" ? -1 : 0;
    if (by) setAt((chosen + by + rows.length) % Math.max(1, rows.length));
    else if (key === "Enter") run(rows[chosen], (event.nativeEvent as KeyboardEvent).altKey);
    else return;
    event.preventDefault?.();
  };
  return (
    <Modal visible transparent animationType="none" onRequestClose={onClose}>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel="Close"
        onPress={onClose}
        style={{
          position: "absolute",
          inset: 0,
          backgroundColor: `rgba(0,0,0,${t.dark ? 0.44 : 0.18})`,
        }}
      />
      <View
        pointerEvents="box-none"
        style={{ flex: 1, alignItems: "center", paddingHorizontal: 16, paddingTop: height * 0.14 }}
      >
        <DropdownSurface style={{ width: "100%", maxWidth: 600, overflow: "hidden" }}>
          <View
            style={{ flexDirection: "row", alignItems: "center", gap: 10, paddingHorizontal: 18 }}
          >
            <Icon name="search" size={18} color={t.secondary} />
            <TextInput
              ref={field}
              autoFocus
              {...({
                role: "combobox",
                "aria-expanded": rows.length > 0,
                "aria-controls": listId,
                "aria-activedescendant": rows.length ? rowId(chosen) : undefined,
              } as object)}
              accessibilityLabel="Go to a page or do something"
              placeholder="Go to a page or do something"
              placeholderTextColor={withAlpha(t.ink, 0.4)}
              value={typed}
              onChangeText={(text) => {
                setTyped(text);
                waiting.current = null;
                setAt(0);
              }}
              onKeyPress={onKeyPress}
              selectionColor={t.notes}
              style={
                {
                  flex: 1,
                  color: t.ink,
                  fontSize: 18,
                  paddingVertical: 16,
                  outlineWidth: 0,
                } as object
              }
            />
          </View>
          <View style={{ height: 1, backgroundColor: withAlpha(t.ink, 0.1) }} />
          <ScrollView
            {...({ role: "listbox", id: listId, "aria-label": "Pages and commands" } as object)}
            keyboardShouldPersistTaps="handled"
            style={{ maxHeight: height * 0.52 }}
            contentContainerStyle={{ padding: 8 }}
          >
            {groups.map((group) => (
              <View key={group.id} role="group" aria-label={group.title}>
                <Text
                  style={{
                    color: t.secondary,
                    fontSize: 12,
                    fontWeight: "600",
                    paddingHorizontal: 10,
                    paddingTop: 8,
                    paddingBottom: 4,
                  }}
                >
                  {group.title}
                </Text>
                {group.rows.map((row) => (
                  <Row
                    key={row.id}
                    row={row}
                    id={rowId(rows.indexOf(row))}
                    lit={rows[chosen] === row}
                    onPoint={() => setAt(rows.indexOf(row))}
                    onPress={() => run(row)}
                  />
                ))}
              </View>
            ))}
            {!rows.length && (
              <Text style={{ color: t.secondary, fontSize: 15, padding: 14 }}>
                Nothing matches.
              </Text>
            )}
          </ScrollView>
        </DropdownSurface>
      </View>
    </Modal>
  );
}

function Row({
  row,
  id,
  lit,
  onPoint,
  onPress,
}: {
  row: GoToRow;
  id: string;
  lit: boolean;
  onPoint: () => void;
  onPress: () => void;
}) {
  const t = useTheme();
  const page: NoteSummary | null = "page" in row ? row.page : null;
  const command = "command" in row ? row.command : null;
  const ink = command?.destructive ? t.destructive : t.ink;
  const end = command?.keys && drawnKeys(command.keys, isApple());
  return (
    <Pressable
      {...({ role: "option", id, "aria-selected": lit } as object)}
      accessibilityLabel={nameOf(row)}
      accessibilityState={{ selected: lit }}
      focusable={false}
      onHoverIn={onPoint}
      onPress={onPress}
      ref={(node) => {
        if (lit) (node as unknown as HTMLElement | null)?.scrollIntoView?.({ block: "nearest" });
      }}
      style={{
        minHeight: 40,
        flexDirection: "row",
        alignItems: "center",
        gap: 12,
        paddingHorizontal: 10,
        borderRadius: 12,
        backgroundColor: lit ? withAlpha(t.notes, 0.16) : "transparent",
      }}
    >
      <View style={{ width: 24, alignItems: "center" }}>
        {page ? (
          <NoteIcon page={page} size={24} />
        ) : (
          <Icon name={command?.icon ?? "add"} size={18} color={ink} />
        )}
      </View>
      <Text numberOfLines={1} style={{ flex: 1, color: ink, fontSize: 15, fontWeight: "500" }}>
        {nameOf(row)}
      </Text>
      {!!end && <Text style={{ color: t.secondary, fontSize: 13 }}>{end}</Text>}
    </Pressable>
  );
}
