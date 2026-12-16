import { useEffect, useRef } from "react";

/**
 * Lets an open editor confirm before a window command leaves it (NOH-300). In-app navigation
 * already passes through the editor's own Close; the Mac File and Go commands navigate from the
 * shell frame, so they ask the mounted editor first. One editor is open at a time; the most
 * recently mounted guard wins.
 */
type Guard = (proceed: () => void) => void;

let current: { guard: Guard } | null = null;

/** Runs `proceed` now, or after the open editor confirms discarding its unsaved edits. */
export function leaveEditor(proceed: () => void) {
  if (current) current.guard(proceed);
  else proceed();
}

/** Registers the mounted editor's guard. `unsaved` is read when a command arrives. */
export function useLeaveGuard(unsaved: boolean, confirmDiscard: (proceed: () => void) => void) {
  const latest = useRef({ unsaved, confirmDiscard });
  latest.current = { unsaved, confirmDiscard };
  useEffect(() => {
    const entry = {
      guard: (proceed: () => void) =>
        latest.current.unsaved ? latest.current.confirmDiscard(proceed) : proceed(),
    };
    current = entry;
    return () => {
      if (current === entry) current = null;
    };
  }, []);
}
