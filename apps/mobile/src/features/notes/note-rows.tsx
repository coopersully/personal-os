import type { NoteSummary } from "@personal-os/domain";
import { useState } from "react";
import { Text } from "react-native";
import type { RowAction } from "../../components/row-action-button";
import { relativeTime } from "../../components/when";
import { useTheme } from "../../theme";
import { PageRow } from "../tasks/page-parts";
import { confirm } from "../tasks/ui";
import { useNoteChanges } from "./data";
import { NoteIcon } from "./look";
import { MoveSheet } from "./move-sheet";
import { newNote, openNote, wantsBeside } from "./open";
import { noteTitle } from "./queries";
import { useStartFrom } from "./templates";

/** What holding a page offers, and the sheet that one of them opens. */
export function useNoteActions(page: NoteSummary) {
  const changes = useNoteChanges();
  const [moving, setMoving] = useState(false);
  const startFrom = useStartFrom();
  const actions: RowAction[] = [
    ...(page.template
      ? [
          {
            id: "start",
            label: "Start a page",
            icon: "add" as const,
            onPress: () => void startFrom(page),
          },
        ]
      : []),
    {
      id: "pin",
      label: page.pinnedAt ? "Unpin" : "Pin",
      icon: "pin",
      onPress: () => void changes.update(page.id, { pinned: !page.pinnedAt }),
    },
    {
      id: "inside",
      label: "New page inside",
      icon: "add",
      onPress: () => newNote({ parentId: page.id }),
    },
    { id: "move", label: "Move", icon: "project", onPress: () => setMoving(true) },
    {
      id: "trash",
      label: "Move to Trash",
      icon: "trash",
      destructive: true,
      onPress: () => void changes.trash(page.id),
    },
  ];
  const sheet = moving && (
    <MoveSheet
      page={page}
      onMove={(parentId) => void changes.update(page.id, { parentId }, "Couldn’t move this page")}
      onClose={() => setMoving(false)}
    />
  );
  return { actions, sheet };
}

/** One page in a list. Holding it offers what the page's own menu does most. */
export function NoteRow({
  page,
  detail,
  value,
  onOpen,
}: {
  page: NoteSummary;
  detail?: string;
  /** On the right, such as when it changed. It then leaves the line under the title. */
  value?: string;
  /** Runs as the page opens, for a list that closes with it. */
  onOpen?: () => void;
}) {
  const { actions, sheet } = useNoteActions(page);
  const title = noteTitle(page);
  const line =
    detail ??
    [
      page.editedBy === "agent" ? "Edited by your agent" : null,
      value ? null : relativeTime(page.updatedAt),
      page.newest ? `Latest: ${page.newest.title.trim() || "Untitled"}` : page.preview,
    ]
      .filter(Boolean)
      .join(" · ");
  return (
    <>
      <PageRow
        title={title}
        accessibilityLabel={`Open ${title}`}
        accessibilityValue={[value, line].filter(Boolean).join(" · ")}
        value={value}
        detail={<Preview line={line} hidden={page.private} />}
        leading={<NoteIcon page={page} size={value ? 32 : 36} />}
        onPress={(event) => {
          onOpen?.();
          openNote(page.id, wantsBeside(event));
        }}
        hold={actions}
      />
      {sheet}
    </>
  );
}

function Preview({ line, hidden }: { line: string; hidden: boolean }) {
  const t = useTheme();
  if (!line && !hidden) return null;
  return (
    <Text
      numberOfLines={1}
      maxFontSizeMultiplier={1.6}
      style={{ color: t.secondary, fontSize: 13, marginTop: 1 }}
    >
      {[hidden && "Hidden from agents", line].filter(Boolean).join(" · ")}
    </Text>
  );
}

/** A page in Trash: put it back, or delete it for good. */
export function TrashedRow({ page }: { page: NoteSummary }) {
  const changes = useNoteChanges();
  const title = noteTitle(page);
  const restore: RowAction = {
    id: "restore",
    label: "Put back",
    icon: "undo",
    onPress: () => void changes.restore(page.id),
  };
  return (
    <PageRow
      title={title}
      detail={page.trashedAt ? `Deleted ${relativeTime(page.trashedAt)}` : ""}
      leading={<NoteIcon page={page} />}
      onPress={() => openNote(page.id)}
      hold={[restore, deleteForever(title, () => changes.remove(page.id))]}
    />
  );
}
export const deleteForever = (title: string, remove: () => unknown): RowAction => ({
  id: "delete",
  label: "Delete forever",
  icon: "trash",
  destructive: true,
  onPress: () =>
    confirm(
      `Delete “${title}” forever?`,
      "The page, the pages inside it and their history are deleted. This can’t be undone.",
      () => void remove(),
      true,
    ),
});
