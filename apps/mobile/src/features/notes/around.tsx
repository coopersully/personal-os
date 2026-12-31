import {
  isNoteNameable,
  linkNoteMention,
  type Note,
  type NoteAbout,
  noteRecords,
} from "@personal-os/domain";
import { Pressable, Text, View } from "react-native";
import { usePressFeedback } from "../../components/feedback-places";
import { HoldPressable } from "../../components/hold-pressable";
import { useTheme, withAlpha } from "../../theme";
import { RowGroup, SectionTitle } from "../tasks/page-parts";
import { useNoteChanges } from "./data";
import { NoteIcon } from "./look";
import { NoteMap } from "./map";
import { NoteRow, useNoteActions } from "./note-rows";
import { openNote, wantsBeside } from "./open";
import { noteTitle, useNoteConnections, useNotes } from "./queries";

/** Under a page: the pages inside it, and everything one link away. */
export function Around({ note }: { note: Note }) {
  const inside = useNotes({ parentId: note.id, view: "all", limit: 200 }, note.childCount > 0);
  const { data } = useNoteConnections(note.id);
  const named = new Set(noteRecords(note.blocks).map(({ id }) => id));
  const children = note.childCount
    ? (inside.data?.pages ?? []).filter(({ id }) => !named.has(id))
    : [];
  // The page above holds this one on a line of its own, and its name is already at the top.
  const linked = (data?.linked ?? []).filter(
    ({ id, places }) => id !== note.parentId || places.length,
  );
  const mentioned = isNoteNameable(note.title) ? (data?.mentioned ?? []) : [];
  return (
    <View style={{ gap: 10 }}>
      {children.length > 0 && (
        <>
          <SectionTitle title="Pages inside" />
          <RowGroup plain>
            {children.map((page) => (
              <NoteRow key={page.id} page={page} />
            ))}
          </RowGroup>
        </>
      )}
      {linked.length > 0 && (
        <>
          <SectionTitle title="Linked here" />
          <RowGroup plain>
            {linked.map((page) => (
              <PlacesRow key={page.id} page={page} />
            ))}
          </RowGroup>
        </>
      )}
      {mentioned.length > 0 && (
        <>
          <SectionTitle title="Mentioned, not linked" />
          <RowGroup plain>
            {mentioned.map((page) => (
              <PlacesRow key={page.id} page={page} to={note} />
            ))}
          </RowGroup>
        </>
      )}
      <NoteMap note={note} linked={linked} leads={data?.leads ?? []} />
    </View>
  );
}

/** A page that speaks of this one, in its own sentences. With `to`, its words can become a link. */
function PlacesRow({ page, to }: { page: NoteAbout; to?: Pick<Note, "id" | "title"> }) {
  const t = useTheme();
  const { actions, sheet } = useNoteActions(page);
  const link = useLinkMention();
  const title = noteTitle(page);
  return (
    <View style={{ flexDirection: "row", alignItems: "center" }}>
      <HoldPressable
        name={title}
        hold={actions}
        accessibilityRole="button"
        accessibilityLabel={`Open ${title}`}
        accessibilityHint={page.places
          .map(({ before, words, after }) => before + words + after)
          .join(" ")}
        onPress={(event) => openNote(page.id, wantsBeside(event))}
        style={({ pressed }) => ({
          flex: 1,
          minWidth: 0,
          gap: 5,
          paddingHorizontal: 16,
          paddingVertical: 11,
          backgroundColor: pressed ? t.pressed : "transparent",
        })}
      >
        <View style={{ flexDirection: "row", alignItems: "center", gap: 9 }}>
          <NoteIcon page={page} size={24} />
          <Text
            numberOfLines={1}
            style={{ color: t.ink, fontSize: 16, fontWeight: "600", flexShrink: 1 }}
          >
            {title}
          </Text>
        </View>
        {page.places.map(({ block, before, words, after }, at) => (
          <Text
            // biome-ignore lint/suspicious/noArrayIndexKey: one line can speak of it twice.
            key={`${block}:${at}`}
            numberOfLines={3}
            style={{ color: t.secondary, fontSize: 15, lineHeight: 22 }}
          >
            {before}
            <Text
              style={{
                color: t.ink,
                fontWeight: "500",
                backgroundColor: withAlpha(t.notes, t.dark ? 0.3 : 0.16),
              }}
            >
              {words}
            </Text>
            {after}
          </Text>
        ))}
      </HoldPressable>
      {to && (
        <LinkButton label={`Link this page in ${title}`} onPress={() => void link(page, to)} />
      )}
      {sheet}
    </View>
  );
}

function LinkButton({ label, onPress }: { label: string; onPress: () => void }) {
  const t = useTheme();
  const feedback = usePressFeedback("Link");
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityState={{ disabled: feedback.busy, busy: feedback.busy }}
      aria-busy={feedback.busy}
      disabled={feedback.busy}
      onPress={feedback.press(onPress)}
      hitSlop={6}
      style={({ pressed }) => ({
        minHeight: 34,
        marginRight: 14,
        justifyContent: "center",
        paddingHorizontal: 15,
        borderRadius: 17,
        backgroundColor: withAlpha(t.notes, t.dark ? 0.3 : 0.16),
        opacity: pressed ? 0.6 : 1,
      })}
    >
      <Text style={{ color: t.ink, fontSize: 15, fontWeight: "600" }}>{feedback.label}</Text>
    </Pressable>
  );
}

/** Turns the first mention of a page on another one into a link, and back again with Undo. */
function useLinkMention() {
  const { rewrite } = useNoteChanges();
  return (from: NoteAbout, to: Pick<Note, "id" | "title">) =>
    rewrite(
      from.id,
      (blocks) => linkNoteMention(blocks, to.title, { kind: "page", id: to.id }),
      "Linking…",
      `Linked in ${noteTitle(from)}`,
      "Couldn’t link this page",
    );
}
