import { useLeaveGuard } from "../../features/shell/leave-guard";
import { askToDiscard } from "./use-dirty-dismiss";
import { useUnsavedWarning } from "./use-unsaved-warning";

/**
 * In a browser, asks before the frame around a page, a refresh or a closed tab drops what was typed.
 * For a form whose own Close already asks; `useDirtyDismiss` also covers going back.
 */
export function useKeepEdits(unsaved: boolean) {
  useUnsavedWarning(unsaved);
  useLeaveGuard(unsaved, askToDiscard);
}
