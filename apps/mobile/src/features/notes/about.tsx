import { workspaceAccess } from "@personal-os/client-features/navigation";
import type { NoteRecordRef } from "@personal-os/domain";
import { View } from "react-native";
import { useTheme } from "../../theme";
import { useAuth } from "../auth/context";
import { PageRow, Patch, RowGroup, SectionTitle } from "../tasks/page-parts";
import { NoteRow } from "./note-rows";
import { newNote } from "./open";
import { useNotesAbout } from "./queries";

/** The pages that point at a record, and a way to start one, for the record's own page. */
export function NotesAbout({ record }: { record: NoteRecordRef }) {
  const t = useTheme();
  const { state } = useAuth();
  const { data } = useNotesAbout(record);
  // Notes are the person's own. An account shared only in part has none.
  if (!workspaceAccess(state.user).full) return null;
  return (
    <View style={{ gap: 10 }}>
      {!!data?.length && <SectionTitle title="Your notes" />}
      <RowGroup>
        {data?.map((page) => (
          <NoteRow key={page.id} page={page} />
        ))}
        <PageRow
          title="Add note"
          leading={<Patch icon="note" color={t.notes} />}
          onPress={() => newNote({ about: record })}
        />
      </RowGroup>
    </View>
  );
}
