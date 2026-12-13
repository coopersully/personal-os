import { createTaskInputSchema } from "@personal-os/domain";
import { useQueryClient } from "@tanstack/react-query";
import { requireOptionalNativeModule } from "expo";
import { useFocusEffect } from "expo-router";
import * as SecureStore from "expo-secure-store";
import { useCallback } from "react";
import { Alert } from "react-native";
import { toast } from "sonner-native";
import { useAuth } from "../auth/context";
import { refreshTaskReads } from "./data";

type OpenReminder = {
  key: string;
  title: string;
  notes?: string;
  dueAt?: string;
  timezone?: string;
};
const reader = requireOptionalNativeModule<{ readOpen(): Promise<OpenReminder[]> }>(
  "ReminderImport",
);
const pending = new Set<string>();

/** One decision per signed-in account on this phone. Never request access before consent. */
export function useReminderImport() {
  const { state, session } = useAuth();
  const owner = state.user?.id;
  const client = useQueryClient();
  useFocusEffect(
    useCallback(() => {
      if (!reader || !owner) return;
      const key = "tasks.reminder-import." + owner;
      if (pending.has(key)) return;
      const epoch = session.epoch();
      const api = session.api();
      let mounted = true;
      const current = () => epoch === session.epoch();
      const offer = async () => {
        if (!mounted || !current() || pending.has(key)) return;
        pending.add(key);
        try {
          if ((await SecureStore.getItemAsync(key)) || !mounted || !current()) return;
          const accepted = await new Promise<boolean>((resolve) =>
            Alert.alert(
              "Copy open Apple reminders to Tasks?",
              "Copy titles, notes and due dates into your nohmi Inbox once. Apple Reminders stays unchanged. Alerts and repeats won’t transfer.",
              [
                { text: "No thanks", style: "cancel", onPress: () => resolve(false) },
                { text: "Copy reminders", onPress: () => resolve(true) },
              ],
            ),
          );
          if (!current()) return;
          if (!accepted) {
            await SecureStore.setItemAsync(key, "declined");
            return;
          }
          const id = toast.loading("Copying reminders…");
          try {
            const rows = await reader.readOpen();
            // Validate before writing. Stable source keys make partial retries safe.
            const tasks = rows.map(({ key: idempotencyKey, ...fields }) =>
              createTaskInputSchema.parse({ ...fields, idempotencyKey }),
            );
            for (const task of tasks) {
              if (!current()) throw new Error("Session changed");
              await api.createTask(task);
            }
            if (!current()) throw new Error("Session changed");
            await SecureStore.setItemAsync(key, "copied");
            toast.success(
              tasks.length === 0
                ? "No open reminders to copy"
                : tasks.length === 1
                  ? "Copied 1 reminder"
                  : "Copied " + tasks.length + " reminders",
              { id },
            );
          } catch {
            if (current())
              toast.error("Couldn’t finish copying reminders. Check Reminders access and retry.", {
                id,
                action: { label: "Retry", onClick: () => void offer() },
              });
            else toast.dismiss(id);
          } finally {
            if (current()) await refreshTaskReads(client);
          }
        } catch {
          if (current()) toast.error("Couldn’t save your Reminders choice.");
        } finally {
          pending.delete(key);
        }
      };
      void Promise.resolve().then(offer);
      return () => {
        mounted = false;
      };
    }, [owner, session, client]),
  );
}
