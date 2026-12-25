import type { KnowledgeRecord } from "@personal-os/domain";
import { randomUUID } from "expo-crypto";
import { actionToast } from "../../components/action-toast";
import type { RowAction } from "../../components/row-action-button";
import {
  type Feedback,
  type MemoryAccess,
  type MemoryApi,
  readMemory,
  statusOf,
  type useMemoryCommands,
} from "./authority";
import { linkedMemoryIds, memoryStatement } from "./presentation";
import { confirmTrash } from "./trash";

/** What a row needs to say about a memory for its menu. */
export type HeldMemory = Pick<KnowledgeRecord, "id" | "ownerHeld"> &
  Partial<Pick<KnowledgeRecord, "status" | "trashedAt">>;
export type MemoryHold = (memory: HeldMemory) => RowAction[] | undefined;

/**
 * What holding a memory does, on every list that shows one. A row can be older than the memory, so
 * each change reads it first and names the revision it changes.
 */
export function useMemoryHold({
  api,
  access,
  commands,
  retain,
  correct,
  changed,
  nameOf,
}: {
  api: MemoryApi;
  access: MemoryAccess;
  commands: ReturnType<typeof useMemoryCommands>;
  retain: (id: string, feedback: Feedback) => void;
  /** Opens the memory in its editor. */
  correct: (id: string) => void;
  changed: () => void;
  /** A linked memory's words, when this visit has read them. */
  nameOf: (id: string) => string | undefined;
}): MemoryHold {
  const send = (record: KnowledgeRecord, action: "confirm" | "trash") =>
    void commands.run({
      loading: action === "confirm" ? "Confirming memory…" : "Moving to Trash…",
      failure: "Couldn’t confirm this change. Check the memory before trying again.",
      request: () =>
        api.updateKnowledge({
          action,
          recordId: record.id,
          expectedRevision: record.revision,
          mutationKey: randomUUID(),
        }),
      complete: () => {
        changed();
        return { message: action === "confirm" ? "Memory confirmed." : "Moved to Trash." };
      },
      rejected: (error) => {
        const status = statusOf(error);
        if (status !== 409 && status !== 404) return undefined;
        changed();
        return "This memory changed. Look at it again before trying.";
      },
      retain,
    });
  async function read(id: string) {
    try {
      const record = await readMemory(access, new AbortController().signal, () =>
        api.getKnowledge({ id }),
      );
      if (!record) return undefined;
      if (!("state" in record) && !record.trashedAt) return record;
      actionToast("That memory is already gone.").info();
      changed();
    } catch {
      actionToast("Couldn’t read this memory. Try again.").error();
    }
    return undefined;
  }
  const disabled = commands.busy;
  return ({ id, ownerHeld, status = "active", trashedAt }) => {
    if (trashedAt || (status !== "active" && status !== "disputed")) return undefined;
    return [
      ...(!ownerHeld || status === "disputed"
        ? [
            {
              id: "confirm",
              label: "That’s right",
              icon: "check" as const,
              disabled,
              onPress: () => void read(id).then((record) => record && send(record, "confirm")),
            },
          ]
        : []),
      { id: "correct", label: "Correct it", icon: "edit", onPress: () => correct(id) },
      {
        id: "trash",
        label: "Move to Trash",
        icon: "trash",
        destructive: true,
        disabled,
        onPress: () =>
          void read(id).then(
            (record) =>
              record &&
              confirmTrash(
                memoryStatement(record),
                linkedMemoryIds(record).map((linked) => nameOf(linked) ?? "Another memory"),
                () => send(record, "trash"),
              ),
          ),
      },
    ];
  };
}
