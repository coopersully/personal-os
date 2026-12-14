import { actionToast, dismissToast } from "./action-toast";

const notice = actionToast("Undo");

export const undoToastOptions = (onPress: () => void) =>
  ({
    action: { label: "Undo", onClick: onPress },
    duration: 10_000,
  }) as const;

/** One confirmed change can be reversed once, within the session that made it. */
export function undoFeedback(
  current: () => boolean,
  restore: () => Promise<unknown>,
  refresh?: () => void,
) {
  let used = false;
  return undoToastOptions(async () => {
    if (used || !current()) return;
    used = true;
    const id = notice.loading("Undoing…");
    try {
      await restore();
      if (current()) notice.success("Action undone", { id });
    } catch {
      if (current()) notice.error("Couldn’t confirm Undo. Check the latest record.", { id });
    } finally {
      if (current()) refresh?.();
      else dismissToast(id);
    }
  });
}
