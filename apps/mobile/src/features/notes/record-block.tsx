import {
  type NoteRecord,
  type NoteRecordKind,
  type NoteRecordRef,
  noteRecordKindLabels,
} from "@personal-os/domain";
import { useEffect, useState } from "react";
import { Pressable, Text, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { Group, SearchField, SectionNote } from "../../components/forms/form-rows";
import { hairline } from "../../components/hairline";
import { Icon } from "../../components/icons";
import { KeyboardScrollView } from "../../components/keyboard-scroll-view";
import { Modal } from "../../components/modal";
import { SheetHeader } from "../../components/sheet-header";
import { spacing, touchTarget, useTheme, withAlpha, workspaceColor } from "../../theme";
import { recordIcons } from "./add-menu";
import { NoteIcon } from "./look";
import { openNote, openRecord, wantsBeside } from "./open";
import { useRecordSearch } from "./queries";

const owners: Record<NoteRecordKind, string> = {
  page: "notes",
  task: "tasks",
  project: "tasks",
  goal: "tasks",
  event: "calendar",
  mail: "mail",
  account: "finances",
};

export const isCollection = (record: NoteRecord | undefined) =>
  record?.state === "ok" && record.kind === "page" && record.detail === "Collection";

/** Its workspace's color with a light glyph, or a page's own tile. */
function RecordPicture({ record, size = 32 }: { record: NoteRecord; size?: number }) {
  const t = useTheme();
  if (record.state === "ok" && record.kind === "page")
    return (
      <NoteIcon
        size={size}
        page={{
          title: record.title,
          kind: isCollection(record) ? "collection" : "page",
          icon: record.icon,
          color: record.color as never,
        }}
      />
    );
  const color = workspaceColor(t, owners[record.kind]);
  return (
    <View
      style={{
        width: size,
        height: size,
        borderRadius: size * 0.28,
        borderCurve: "continuous",
        alignItems: "center",
        justifyContent: "center",
        backgroundColor: record.state === "ok" ? color : withAlpha(t.ink, 0.1),
      }}
    >
      <Icon
        name={recordIcons[record.kind]}
        size={Math.round(size * 0.55)}
        color={record.state === "ok" ? t.canvas : t.secondary}
      />
    </View>
  );
}
const recordWords = (record: NoteRecord) => {
  const kind = noteRecordKindLabels[record.kind];
  if (record.state === "ok")
    return {
      title: record.title,
      detail: [kind, record.done ? "Done" : record.detail].filter(Boolean).join(" · "),
    };
  return {
    title: record.state === "missing" ? `${kind} not found` : kind,
    detail: record.state === "missing" ? "It was deleted, or is in Trash" : "You can’t open this",
  };
};

/** Another workspace's record, as it is now. Tapping it opens the record itself. */
export function RecordCard({
  reference,
  record,
  disabled = false,
}: {
  reference: NoteRecordRef;
  /** Undefined until it has been read. */
  record: NoteRecord | undefined;
  disabled?: boolean;
}) {
  const t = useTheme();
  const kind = noteRecordKindLabels[reference.kind];
  const line = {
    height: hairline,
    position: "absolute",
    left: 0,
    right: 0,
    backgroundColor: withAlpha(t.ink, 0.12),
  } as const;
  const { title, detail } = record ? recordWords(record) : { title: kind, detail: "" };
  const opens = !disabled && record?.state === "ok";
  return (
    <Pressable
      accessibilityRole={opens ? "button" : undefined}
      accessibilityLabel={opens ? `Open ${title}` : title}
      accessibilityValue={detail ? { text: detail } : undefined}
      disabled={!opens}
      onPress={(event) =>
        reference.kind === "page"
          ? openNote(reference.id, wantsBeside(event))
          : openRecord(reference)
      }
      style={({ pressed }) => ({
        flex: 1,
        flexDirection: "row",
        alignItems: "center",
        gap: 12,
        minHeight: touchTarget,
        paddingVertical: 9,
        opacity: pressed ? 0.6 : 1,
      })}
    >
      <View style={[line, { top: 0 }]} />
      {/* Over the next record's own line, so a run of them has one between each. */}
      <View style={[line, { bottom: -hairline }]} />
      <RecordPicture size={24} record={record ?? { ...reference, state: "no_access" }} />
      <View
        style={{
          flex: 1,
          minWidth: 0,
          flexDirection: "row",
          flexWrap: "wrap",
          alignItems: "baseline",
          columnGap: 12,
        }}
      >
        <Text
          numberOfLines={2}
          maxFontSizeMultiplier={1.6}
          style={{
            color: record?.state === "ok" && !record.done ? t.ink : t.secondary,
            flexGrow: 1,
            fontSize: 17,
            textDecorationLine: record?.state === "ok" && record.done ? "line-through" : "none",
          }}
        >
          {title}
        </Text>
        {!!detail && (
          <Text
            numberOfLines={1}
            maxFontSizeMultiplier={1.6}
            style={{ color: t.secondary, fontSize: 14 }}
          >
            {detail}
          </Text>
        )}
      </View>
    </Pressable>
  );
}

/** Finds a record to put on the page. */
export function RecordPicker({
  kind,
  except,
  onPick,
  onClose,
}: {
  kind: NoteRecordKind;
  /** The page itself, which can't hold itself. */
  except: string;
  onPick: (record: NoteRecordRef) => void;
  onClose: () => void;
}) {
  const t = useTheme();
  const insets = useSafeAreaInsets();
  const [typed, setTyped] = useState("");
  const [term, setTerm] = useState("");
  useEffect(() => {
    const timer = setTimeout(() => setTerm(typed.trim()), 200);
    return () => clearTimeout(timer);
  }, [typed]);
  const { data, isPending } = useRecordSearch(kind, term);
  const name = noteRecordKindLabels[kind].toLowerCase();
  const found = data?.filter(({ id }) => id !== except);
  return (
    <Modal visible animationType="slide" presentationStyle="pageSheet" onRequestClose={onClose}>
      <View
        style={{
          flex: 1,
          backgroundColor: t.canvas,
          paddingTop: 20,
          paddingHorizontal: spacing.page,
          paddingBottom: Math.max(insets.bottom, 20),
        }}
      >
        <SheetHeader
          title={`Add ${/^[aeiou]/.test(name) ? "an" : "a"} ${name}`}
          onClose={onClose}
          inset={false}
        />
        <SearchField
          accessibilityLabel={`Search for ${/^[aeiou]/.test(name) ? "an" : "a"} ${name}`}
          placeholder="Search"
          value={typed}
          onChangeText={setTyped}
          autoFocus
          style={{ marginTop: spacing.md }}
        />
        <KeyboardScrollView>
          {found && (
            <Group>
              {found.map((record) => {
                const { title, detail } = recordWords(record);
                return (
                  <Pressable
                    key={record.id}
                    accessibilityRole="button"
                    accessibilityLabel={title}
                    onPress={() => {
                      onPick({ kind: record.kind, id: record.id });
                      onClose();
                    }}
                    style={({ pressed }) => ({
                      flexDirection: "row",
                      alignItems: "center",
                      gap: 12,
                      minHeight: 56,
                      paddingHorizontal: 14,
                      paddingVertical: 8,
                      opacity: pressed ? 0.6 : 1,
                    })}
                  >
                    <RecordPicture record={record} />
                    <View style={{ flex: 1 }}>
                      <Text style={{ color: t.ink, fontSize: 16 }}>{title}</Text>
                      <Text style={{ color: t.secondary, fontSize: 13 }}>{detail}</Text>
                    </View>
                  </Pressable>
                );
              })}
              {!found.length && !isPending && (
                <SectionNote>{term ? "Nothing matches." : "Nothing here yet."}</SectionNote>
              )}
            </Group>
          )}
        </KeyboardScrollView>
      </View>
    </Modal>
  );
}
