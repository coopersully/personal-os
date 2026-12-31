import type { Note, NoteVersionPage } from "@personal-os/domain";
import { useQuery } from "@tanstack/react-query";
import { useMemo, useState } from "react";
import { Text, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { actionToast } from "../../components/action-toast";
import { FootButton, FootButtons, footSpace } from "../../components/forms/foot-buttons";
import { FormBody, SectionNote } from "../../components/forms/form-rows";
import { KeyboardScrollView } from "../../components/keyboard-scroll-view";
import { Modal } from "../../components/modal";
import { Placeholder } from "../../components/placeholder";
import { SheetHeader } from "../../components/sheet-header";
import { dayAndTime } from "../../components/when";
import { plainReason } from "../../lib/plain-reason";
import { spacing, useTheme } from "../../theme";
import { useAuth } from "../auth/context";
import { PageRow, RowGroup } from "../tasks/page-parts";
import { Action } from "../tasks/ui";
import { useNoteChanges } from "./data";
import { EditorBody } from "./editor";
import { useNoteRecords } from "./queries";
import { NoteSession } from "./session";
import { useEditor } from "./use-editor";

/** How a page read before, and a way back to any of it. */
export function HistorySheet({
  page,
  beforeRestore,
  onClose,
}: {
  page: Pick<Note, "id" | "revision">;
  /** Sends what is still unsaved, so going back can itself be undone from here. */
  beforeRestore: () => Promise<boolean>;
  onClose: () => void;
}) {
  const t = useTheme();
  const insets = useSafeAreaInsets();
  const api = useAuth().session.api();
  const { applied } = useNoteChanges();
  const [open, setOpen] = useState<string | null>(null);
  const [restoring, setRestoring] = useState(false);
  const versions = useQuery({
    queryKey: ["notes", "versions", page.id, page.revision],
    queryFn: () => api.listNoteVersions(page.id),
  });
  const version = useQuery({
    queryKey: ["notes", "version", page.id, open],
    queryFn: () => api.getNoteVersion(page.id, open as string),
    enabled: open !== null,
    staleTime: Number.POSITIVE_INFINITY,
  });
  const restore = async (id: string) => {
    setRestoring(true);
    try {
      if (!(await beforeRestore())) throw new Error("Your last words are not saved yet.");
      applied(await api.restoreNoteVersion(page.id, id));
      onClose();
    } catch (error) {
      actionToast("Couldn’t go back to this version").error(plainReason(error));
    }
    setRestoring(false);
  };
  const shown = versions.data?.find(({ id }) => id === open);
  return (
    <Modal visible animationType="slide" presentationStyle="pageSheet" onRequestClose={onClose}>
      <View style={{ flex: 1, backgroundColor: t.canvas, paddingTop: 20 }}>
        <SheetHeader title={shown ? dayAndTime(shown.createdAt) : "History"} onClose={onClose} />
        {open === null ? (
          <FormBody>
            {versions.isPending ? (
              <Placeholder label="Loading history" />
            ) : !versions.data ? (
              <Action label="Retry loading" onPress={() => void versions.refetch()} />
            ) : versions.data.length ? (
              <RowGroup>
                {versions.data.map((one) => (
                  <PageRow
                    key={one.id}
                    title={dayAndTime(one.createdAt)}
                    detail={one.preview.slice(0, 90) || "Empty page"}
                    value={one.editedBy === "agent" ? "Agent" : "You"}
                    onPress={() => setOpen(one.id)}
                  />
                ))}
              </RowGroup>
            ) : (
              <SectionNote>Earlier versions show here once this page changes.</SectionNote>
            )}
          </FormBody>
        ) : (
          <>
            <KeyboardScrollView
              contentContainerStyle={{
                padding: spacing.page,
                paddingBottom: footSpace + insets.bottom + 24,
              }}
            >
              {version.data ? (
                <Version key={version.data.id} version={version.data} pageId={page.id} />
              ) : version.isError ? (
                <Action label="Retry loading" onPress={() => void version.refetch()} />
              ) : (
                <Placeholder label="Loading this version" />
              )}
            </KeyboardScrollView>
            <FootButtons>
              <FootButton label="All versions" onPress={() => setOpen(null)} />
              <FootButton
                color={t.notes}
                label={restoring ? "Going back…" : "Use this version"}
                disabled={restoring || !version.data}
                onPress={() => void restore(open)}
              />
            </FootButtons>
          </>
        )}
      </View>
    </Modal>
  );
}

const nowhere = () => {
  throw new Error("An earlier version can't be changed.");
};
function Version({ version, pageId }: { version: NoteVersionPage; pageId: string }) {
  const t = useTheme();
  const session = useMemo(
    () =>
      new NoteSession({
        id: pageId,
        api: nowhere,
        drafts: { write: () => true, forget: () => {} },
        note: version as unknown as Note,
      }),
    [version, pageId],
  );
  const records = useNoteRecords(version.blocks);
  const editor = useEditor(session, {
    records,
    onRecord: () => {},
    onLinkedPage: async () => null,
    onNewPage: () => {},
    onPictures: () => {},
    onTask: async () => null,
  });
  return (
    <>
      <Text
        accessibilityRole="header"
        style={{ color: t.ink, fontSize: 28, fontWeight: "700", marginBottom: 12 }}
      >
        {version.title || "Untitled"}
      </Text>
      <EditorBody session={session} editor={editor} records={records} readOnly />
    </>
  );
}
