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
import { Icon } from "../../components/icons";
import { KeyboardScrollView } from "../../components/keyboard-scroll-view";
import { Modal } from "../../components/modal";
import { SheetHeader } from "../../components/sheet-header";
import { spacing, useTheme, withAlpha, workspaceColor } from "../../theme";
import { recordIcons } from "./add-menu";
import { NoteIcon } from "./look";
import { openRecord } from "./open";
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

function RecordPicture({ record }: { record: NoteRecord }) {
  const t = useTheme();
  if (record.state === "ok" && record.kind === "page")
    return (
      <NoteIcon
        size={32}
        page={{
          title: record.title,
          kind: record.detail === "Collection" ? "collection" : "page",
          icon: record.icon,
          color: record.color as never,
        }}
      />
    );
  const color = workspaceColor(t, owners[record.kind]);
  return (
    <View
      style={{
        width: 32,
        height: 32,
        borderRadius: 9,
        alignItems: "center",
        justifyContent: "center",
        backgroundColor: withAlpha(color, t.dark ? 0.24 : 0.14),
      }}
    >
      <Icon name={recordIcons[record.kind]} size={18} color={color} />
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
  const { title, detail } = record ? recordWords(record) : { title: kind, detail: "" };
  const opens = !disabled && record?.state === "ok";
  return (
    <Pressable
      accessibilityRole={opens ? "button" : undefined}
      accessibilityLabel={opens ? `Open ${title}` : title}
      accessibilityValue={detail ? { text: detail } : undefined}
      disabled={!opens}
      onPress={() => openRecord(reference)}
      style={({ pressed }) => ({
        flex: 1,
        flexDirection: "row",
        alignItems: "center",
        gap: 12,
        minHeight: 56,
        paddingHorizontal: 14,
        paddingVertical: 10,
        borderRadius: 18,
        borderCurve: "continuous",
        backgroundColor: t.surface,
        opacity: pressed ? 0.6 : 1,
      })}
    >
      <RecordPicture record={record ?? { ...reference, state: "no_access" }} />
      <View style={{ flex: 1, minWidth: 0 }}>
        <Text
          numberOfLines={2}
          maxFontSizeMultiplier={1.6}
          style={{
            color: record?.state === "ok" && !record.done ? t.ink : t.secondary,
            fontSize: 16,
            fontWeight: "500",
            textDecorationLine: record?.state === "ok" && record.done ? "line-through" : "none",
          }}
        >
          {title}
        </Text>
        {!!detail && (
          <Text
            numberOfLines={1}
            maxFontSizeMultiplier={1.6}
            style={{ color: t.secondary, fontSize: 13, marginTop: 1 }}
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
