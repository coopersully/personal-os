import type { TaskWorkspaceItem } from "@personal-os/domain";
import { useState } from "react";
import { Pressable, Text, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { Modal } from "../../components/modal";
import { SheetHeader } from "../../components/sheet-header";
import { spacing, tabular, useTheme } from "../../theme";
import { actWithUndo, itemKey, useTaskAction, useTaskApi } from "./data";
import { dayAhead, dueWords, type LocalDay } from "./today-items";

type Answer = "today" | "later" | "done";
/** Later means a week from today: far enough to leave To-do, near enough to come back. */
const laterDays = 7;

/** What was planned or due before today, one card at a time: Today, Later or Done. */
export function OlderPlans({
  items,
  day,
  onClose,
}: {
  items: readonly TaskWorkspaceItem[];
  day: LocalDay;
  onClose: () => void;
}) {
  const t = useTheme();
  const api = useTaskApi();
  const action = useTaskAction();
  // An answered card leaves at once; the list behind it catches up on its own.
  const [answered, setAnswered] = useState<ReadonlySet<string>>(new Set());
  const waiting = items.filter((item) => !item.readOnly && !answered.has(itemKey(item)));
  const [top] = waiting;
  const [total] = useState(waiting.length);

  async function move(item: TaskWorkspaceItem, days: number) {
    const target = dayAhead(day, days);
    if (item.kind === "task") {
      const { id, revision, workDay } = item.record;
      const saved = await api.updateTask(id, {
        workDay: target.date,
        expectedRevision: revision,
      });
      return () =>
        api.updateTask(id, { workDay: workDay ?? null, expectedRevision: saved.revision });
    }
    // A reminder has only its time, so today is an hour from now.
    const { id, updatedAt, dueAt } = item.record;
    const at = days ? target.at : new Date(Date.now() + 3_600_000).toISOString();
    const saved = await api.updateReminder(id, { dueAt: at, expectedUpdatedAt: updatedAt });
    return () => api.updateReminder(id, { dueAt, expectedUpdatedAt: saved.updatedAt });
  }
  const answer = (item: TaskWorkspaceItem, choice: Answer) => {
    const key = itemKey(item);
    void action.run<() => Promise<unknown>>(
      "Saving…",
      async () =>
        choice === "done"
          ? (await actWithUndo(api, item, "complete")).undo
          : move(item, choice === "today" ? 0 : laterDays),
      () => {
        setAnswered((keys) => new Set([...keys, key]));
        if (waiting.length === 1) onClose();
      },
      undefined,
      () => ({
        message: { today: "Moved to today", later: "Moved to next week", done: "Completed" }[
          choice
        ],
      }),
      async (undo) => {
        await undo();
        setAnswered((keys) => new Set([...keys].filter((other) => other !== key)));
      },
    );
  };
  const planned = (item: TaskWorkspaceItem) => {
    const work = item.kind === "task" ? item.record.workDay : null;
    if (!work) return `It was ${dueWords(item.record.dueAt, day)}.`;
    return `You planned it for ${new Intl.DateTimeFormat("en-US", {
      weekday: "long",
      month: "long",
      day: "numeric",
      timeZone: "UTC",
    }).format(new Date(`${work}T12:00:00Z`))}.`;
  };
  return (
    <Modal visible animationType="slide" presentationStyle="pageSheet" onRequestClose={onClose}>
      <SafeAreaView style={{ flex: 1, backgroundColor: t.canvas }}>
        <SheetHeader title="From before" label="Close" onClose={onClose} />
        <View style={{ padding: 18 }}>
          {top && (
            <View
              style={{
                borderRadius: 24,
                borderCurve: "continuous",
                backgroundColor: t.surface,
                padding: 18,
                gap: spacing.sm,
              }}
            >
              <Text style={{ color: t.secondary, fontSize: 14, ...tabular }}>
                {`${Math.max(1, total - waiting.length + 1)} of ${total}`}
              </Text>
              <Text
                accessibilityRole="header"
                style={{ color: t.ink, fontSize: 23, lineHeight: 28, fontWeight: "700" }}
              >
                {top.record.title}
              </Text>
              <Text style={{ color: t.secondary, fontSize: 15 }}>{planned(top)}</Text>
              <View style={{ flexDirection: "row", gap: 10, marginTop: spacing.md }}>
                {(["done", "later", "today"] as const).map((choice) => (
                  <Pressable
                    key={choice}
                    accessibilityRole="button"
                    accessibilityState={{ disabled: action.pending }}
                    disabled={action.pending}
                    onPress={() => answer(top, choice)}
                    style={({ pressed }) => ({
                      flex: 1,
                      minHeight: 48,
                      borderRadius: 24,
                      alignItems: "center",
                      justifyContent: "center",
                      backgroundColor: choice === "today" ? t.tasks : t.canvas,
                      opacity: action.pending || pressed ? 0.6 : 1,
                    })}
                  >
                    <Text
                      maxFontSizeMultiplier={1.6}
                      style={{
                        color: choice === "today" ? t.white : t.ink,
                        fontSize: 16,
                        fontWeight: "600",
                      }}
                    >
                      {{ today: "Today", later: "Later", done: "Done" }[choice]}
                    </Text>
                  </Pressable>
                ))}
              </View>
            </View>
          )}
        </View>
      </SafeAreaView>
    </Modal>
  );
}
