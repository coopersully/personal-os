import { ApiClientError } from "@personal-os/api-client";
import { type CreateTaskInput, createTaskInputSchema } from "@personal-os/domain";
import { useQueryClient } from "@tanstack/react-query";
import { requireOptionalNativeModule } from "expo";
import * as SecureStore from "expo-secure-store";
import { useEffect, useSyncExternalStore } from "react";
import { createListeners } from "../../lib/listeners";
import { useAuth } from "../auth/context";
import { refreshTaskReads } from "../tasks/data";
import type { RemindersCopy } from "./reminders";

export type { RemindersCopy } from "./reminders";

type OpenReminder = {
  /** Made from the reminder's own identifier, so copying again never makes a second to-do. */
  key: string;
  title: string;
  notes?: string;
  dueAt?: string;
  timezone?: string;
};
const reader = requireOptionalNativeModule<{ readOpen(): Promise<OpenReminder[]> }>(
  "ReminderImport",
);
const longestTitle = 240;
const longestNotes = 10_000;
const waiting: RemindersCopy = { status: "idle" };

// The copy goes on while the person does, so it is kept outside the page that started it.
const copies = new Map<string, RemindersCopy>();
const { notify, subscribe } = createListeners();
const savedKey = (owner: string) => `tasks.reminder-import.${owner}`;

/** What the phone read, as to-dos. Alerts and repeats don't come along. */
export function remindersAsTasks(rows: readonly OpenReminder[]): CreateTaskInput[] {
  return rows.flatMap(({ key, title, notes, dueAt, timezone }) => {
    const parsed = createTaskInputSchema.safeParse({
      title: title.trim().slice(0, longestTitle),
      ...(notes && { notes: notes.trim().slice(0, longestNotes) }),
      ...(dueAt && { dueAt }),
      ...(timezone && { timezone }),
      idempotencyKey: key,
    });
    // A reminder with no words has nothing to copy.
    return parsed.success ? [parsed.data] : [];
  });
}

export function useRemindersCopy(): { copy: RemindersCopy; start: () => void } | null {
  const { state, session } = useAuth();
  const owner = state.user?.id;
  const client = useQueryClient();
  const read = () => (owner && copies.get(owner)) || waiting;
  const copy = useSyncExternalStore(subscribe, read, read);
  useEffect(() => {
    if (!owner || copies.has(owner)) return;
    let live = true;
    void SecureStore.getItemAsync(savedKey(owner))
      .then((saved) => {
        const total = Number(saved?.split(":")[1] ?? 0);
        if (!live || !saved?.startsWith("copied") || copies.has(owner)) return;
        copies.set(owner, { status: "copied", total });
        notify();
      })
      .catch(() => {});
    return () => {
      live = false;
    };
  }, [owner]);
  if (!reader || !owner) return null;

  const run = async () => {
    const epoch = session.epoch();
    const set = (next: RemindersCopy) => {
      copies.set(owner, next);
      notify();
    };
    const same = () => epoch === session.epoch();
    set({ status: "reading" });
    try {
      const tasks = remindersAsTasks(await reader.readOpen());
      const api = session.api();
      for (const [done, task] of tasks.entries()) {
        if (!same()) return set(waiting);
        set({ status: "copying", done, total: tasks.length });
        await api.createTask(task).catch((error: unknown) => {
          // It was copied before and changed in nohmi since. nohmi's own stays.
          if (!(error instanceof ApiClientError && error.status === 409)) throw error;
        });
      }
      set({ status: "copied", total: tasks.length });
      await SecureStore.setItemAsync(savedKey(owner), `copied:${tasks.length}`).catch(() => {});
      await refreshTaskReads(client);
    } catch (error) {
      const code = error instanceof Error && "code" in error ? error.code : undefined;
      set({ status: code === "ERR_REMINDER_ACCESS_DENIED" ? "denied" : "failed" });
    }
  };
  return {
    copy,
    start: () => {
      if (copy.status !== "reading" && copy.status !== "copying" && copy.status !== "copied")
        void run();
    },
  };
}
