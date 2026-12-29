import { ScrollView, StyleSheet, Text } from "react-native";
import { DropdownSurface } from "../../components/dropdown";
import { dragDismissMode } from "../../components/keyboard-dismiss";
import { Placeholder } from "../../components/placeholder";
import { useTheme } from "../../theme";
import { Action } from "../tasks/ui";
import { NoteRow } from "./note-rows";
import { useNotes } from "./queries";
import { useSettled } from "./use-settled";

/** What the header finds from a page that has no list to filter: a note itself, or Trash. */
export function NoteSearchResults({ query, onOpen }: { query: string; onOpen: () => void }) {
  const t = useTheme();
  const q = useSettled(query);
  const found = useNotes({ view: "recent", limit: 20, ...(q && { q }) });
  const pages = found.data?.pages ?? [];
  return (
    <DropdownSurface style={styles.results}>
      <ScrollView
        keyboardShouldPersistTaps="handled"
        keyboardDismissMode={dragDismissMode()}
        contentContainerStyle={styles.content}
      >
        {found.isPending ? (
          <Placeholder label="Searching notes" />
        ) : !found.data ? (
          <Action label="Search again" onPress={() => void found.refetch()} />
        ) : pages.length ? (
          pages.map((page) => <NoteRow key={page.id} page={page} onOpen={onOpen} />)
        ) : (
          <Text style={[styles.none, { color: t.secondary }]}>No notes match</Text>
        )}
      </ScrollView>
    </DropdownSurface>
  );
}
const styles = StyleSheet.create({
  results: {
    position: "absolute",
    top: 60,
    left: 0,
    right: 0,
    maxHeight: 460,
    overflow: "hidden",
  },
  content: { padding: 14, gap: 4 },
  none: { fontSize: 13, paddingVertical: 8 },
});
