import { useEffect, useRef } from "react";

/**
 * Lets every open form confirm before something around the page leaves it (NOH-300): the lists,
 * bars and menus of the frame, and the Mac's File and Go commands. In-app navigation already passes
 * through the editor's own Close. Only a form with unsaved edits is asked, the newest first.
 */
type Guard = (proceed: () => void) => void;

const guards = new Set<{ unsaved: () => boolean; confirm: Guard }>();

/** Runs `proceed` now, or after each form with unsaved edits confirms discarding them. */
export function leaveEditor(proceed: () => void) {
  const asked = [...guards].filter(({ unsaved }) => unsaved());
  const next = () => {
    const guard = asked.pop();
    if (guard) guard.confirm(next);
    else proceed();
  };
  next();
}

/** Registers a mounted form's guard. `unsaved` is read when something wants to leave. */
export function useLeaveGuard(unsaved: boolean, confirmDiscard: Guard) {
  const latest = useRef({ unsaved, confirmDiscard });
  latest.current = { unsaved, confirmDiscard };
  useEffect(() => {
    const entry = {
      unsaved: () => latest.current.unsaved,
      confirm: (proceed: () => void) => latest.current.confirmDiscard(proceed),
    };
    guards.add(entry);
    return () => {
      guards.delete(entry);
    };
  }, []);
}
