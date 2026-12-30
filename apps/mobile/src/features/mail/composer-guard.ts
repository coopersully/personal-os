/**
 * Asks an open composer before something closes it: `proceed` runs at once when nothing typed
 * would be lost, after the person confirms when it would, and never while a write runs. `decline`
 * runs instead when the composer stays: the person cancelled, or a write is running.
 */
export type ComposerGuard = (proceed: () => void, decline?: () => void) => void;

const guards = new Set<ComposerGuard>();

/** A saved draft or inline forward may be open without a compose or thread URL. */
export function hasOpenComposer() {
  return guards.size > 0;
}

/**
 * Registers the guard of a composer that lives inside an open conversation, such as a reply.
 * Anything that leaves that conversation asks it first. Returns the release.
 */
export function guardConversationComposer(guard: ComposerGuard) {
  guards.add(guard);
  return () => {
    guards.delete(guard);
  };
}

/** Runs `proceed` once every open conversation composer has agreed to close. */
export function leaveConversation(proceed: () => void) {
  const pending = [...guards];
  const next = (index: number) => {
    const guard = pending[index];
    if (guard) guard(() => next(index + 1));
    else proceed();
  };
  next(0);
}
