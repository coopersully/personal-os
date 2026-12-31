import {
  hasBlockText,
  type NoteBlock,
  type NoteRecordRef,
  newBlockId,
  parseInline,
  plainInline,
} from "@personal-os/domain";
import type { RowAction } from "../../components/row-action-button";
import { insertAfter } from "./editing";
import { openLink } from "./inline-text";

type LineHost = {
  blocks: () => readonly NoteBlock[];
  change: (blocks: NoteBlock[]) => void;
  /** Makes a task and says which. */
  task: (title: string) => Promise<string | null>;
  copy: (id: string) => void;
  move: (id: string, by: 1 | -1) => void;
  select: (id: string) => void;
  remove: (id: string) => void;
};

/** A line becomes the task made from it. Words written since stay, with the task under them. */
export async function taskFrom(host: Pick<LineHost, "blocks" | "change" | "task">, id: string) {
  const block = host.blocks().find((one) => one.id === id);
  if (!block || !hasBlockText(block)) return;
  const task = await host.task(plainInline(block.text).trim());
  const now = host.blocks().find((one) => one.id === id);
  if (!task || !now) return;
  const record: NoteRecordRef = { kind: "task", id: task };
  host.change(
    hasBlockText(now) && now.text !== block.text
      ? insertAfter(host.blocks(), id, [
          { type: "record", record, id: newBlockId(), indent: now.indent },
        ]).blocks
      : host
          .blocks()
          .map((one) => (one.id === id ? { type: "record", record, id, indent: one.indent } : one)),
  );
}

/** What a block's menu, its long press and its right-click offer. */
export function lineActions(block: NoteBlock, host: LineHost): RowAction[] {
  const { id } = block;
  const words = hasBlockText(block) && block.type !== "code" ? block.text : "";
  // VoiceOver reads a line as one thing, so the link in it is offered here too.
  const link = parseInline(words).find(({ href }) => href)?.href;
  return [
    ...(plainInline(words).trim()
      ? [
          {
            id: "task",
            label: "Make a task",
            icon: "tasks" as const,
            onPress: () => void taskFrom(host, id),
          },
        ]
      : []),
    ...(link
      ? [
          {
            id: "link",
            label: "Open link",
            icon: "link" as const,
            onPress: () => openLink(link),
          },
        ]
      : []),
    { id: "copy", label: "Copy", icon: "copy", onPress: () => host.copy(id) },
    { id: "up", label: "Move up", icon: "arrowUp", onPress: () => host.move(id, -1) },
    { id: "down", label: "Move down", icon: "arrowDown", onPress: () => host.move(id, 1) },
    { id: "select", label: "Select", icon: "check", onPress: () => host.select(id) },
    {
      id: "delete",
      label: "Delete",
      icon: "trash",
      destructive: true,
      onPress: () => host.remove(id),
    },
  ];
}
