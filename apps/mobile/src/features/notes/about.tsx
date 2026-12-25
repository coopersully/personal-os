import { workspaceAccess } from "@personal-os/client-features/navigation";
import type { NoteRecordRef } from "@personal-os/domain";
import { Platform, View } from "react-native";
import { Action, Section } from "../../components/forms/form-rows";
import { useAuth } from "../auth/context";
import { RowGroup, SectionTitle } from "../tasks/page-parts";
import { NoteRow } from "./note-rows";
import { newNote } from "./open";
import { useNotesAbout } from "./queries";

/** The pages that point at a record, and a way to start one. For the record's own page. */
export function NotesAbout({ record, form = false }: { record: NoteRecordRef; form?: boolean }) {
  const { state } = useAuth();
  const { data } = useNotesAbout(record);
  if (!workspaceAccess(state.user).full) return null;
  const add = <Action label="Add note" onPress={() => newNote({ about: record })} />;
  const rows = data?.map((page) => <NoteRow key={page.id} page={page} />);
  // A form keeps its own sections; other pages use rows on a surface.
  if (form)
    return (
      <Section {...(rows?.length ? { title: "Notes" } : {})}>
        {rows}
        {add}
      </Section>
    );
  return (
    <View style={{ gap: 10 }}>
      {!!rows?.length && (
        <>
          <SectionTitle title="Notes" />
          <RowGroup>{rows}</RowGroup>
        </>
      )}
      <View style={{ alignItems: Platform.OS === "web" ? "flex-start" : "center" }}>{add}</View>
    </View>
  );
}
