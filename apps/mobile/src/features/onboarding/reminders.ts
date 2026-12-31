/** How the one-time copy of Apple Reminders into Tasks stands. */
export type RemindersCopy =
  | { status: "idle" | "denied" }
  | { status: "failed" | "reading" }
  | { status: "copying"; done: number; total: number }
  | { status: "copied"; total: number };

/** Apple Reminders can only be read on an iPhone, so nothing offers it elsewhere. */
export function useRemindersCopy(): { copy: RemindersCopy; start: () => void } | null {
  return null;
}
