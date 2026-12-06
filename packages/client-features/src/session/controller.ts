import { type ClientSessionScope, clientSessionScope, sameClientSessionScope } from "./scope.js";

/*
 * Client session lifecycle shared by the browser, iPhone and Mac renderers (NOH-75).
 *
 * The controller owns which account and server the renderer's caches may hold. It does
 * not hold credentials: the browser cookie jar, iPhone Keychain session and Mac bridge
 * keep those. Each renderer reports what it learned (a confirmed identity, an
 * authoritative rejection, a sign-out or a server change) and the controller decides,
 * deterministically, whether a scope ended and why.
 *
 * Rules:
 * - Every transition into `active` or `ended` increments `generation`. A read started
 *   under one generation can pass it back with its confirmation; a stale generation is
 *   ignored, so a late identity response cannot revive an ended session.
 * - `ended` is terminal for its scope. A second rejection, sign-out or server change
 *   after it is a no-op and never reports the scope again. Only a new confirmation
 *   (fresh credentials) starts the next generation.
 * - Replacing the active scope with another account or server ends the old scope first
 *   (`account_replaced` or `origin_changed`), then activates the new one.
 */

export type ClientSessionEndReason =
  | "signed_out"
  | "rejected"
  | "account_replaced"
  | "origin_changed";

export type ClientSessionState =
  | { status: "pending"; generation: number }
  | { status: "active"; generation: number; scope: ClientSessionScope }
  | {
      status: "ended";
      generation: number;
      reason: ClientSessionEndReason;
      scope: ClientSessionScope | null;
    };

export type ClientSessionEvent =
  | { type: "confirmed"; scope: ClientSessionScope; generation?: number }
  | { type: "rejected" }
  | { type: "signedOut" }
  /** `origin` is null when the server changed but its new origin is not known yet. */
  | { type: "originChanged"; origin: string | null };

export type EndedClientSession = Readonly<{
  scope: ClientSessionScope;
  reason: ClientSessionEndReason;
  generation: number;
}>;

export type ClientSessionTransition = {
  state: ClientSessionState;
  /** The scope this transition ended, reported exactly once per scope. */
  ended: EndedClientSession | null;
};

export const initialClientSessionState: ClientSessionState = { status: "pending", generation: 0 };

function end(state: ClientSessionState, reason: ClientSessionEndReason): ClientSessionTransition {
  if (state.status === "ended") return { state, ended: null };
  const generation = state.generation + 1;
  if (state.status === "pending") {
    return { state: { status: "ended", generation, reason, scope: null }, ended: null };
  }
  return {
    state: { status: "ended", generation, reason, scope: state.scope },
    ended: { scope: state.scope, reason, generation },
  };
}

/** Pure transition function; the controller below applies it and notifies once. */
export function reduceClientSession(
  state: ClientSessionState,
  event: ClientSessionEvent,
): ClientSessionTransition {
  switch (event.type) {
    case "rejected":
      return end(state, "rejected");
    case "signedOut":
      return end(state, "signed_out");
    case "originChanged": {
      if (state.status !== "active") return { state, ended: null };
      if (event.origin !== null && new URL(event.origin).origin === state.scope.origin) {
        return { state, ended: null };
      }
      return end(state, "origin_changed");
    }
    case "confirmed": {
      if (event.generation !== undefined && event.generation !== state.generation) {
        return { state, ended: null };
      }
      const scope = clientSessionScope(event.scope);
      if (!scope) return { state, ended: null };
      if (state.status === "active" && sameClientSessionScope(state.scope, scope)) {
        return { state, ended: null };
      }
      const replaced =
        state.status === "active"
          ? end(state, scope.origin === state.scope.origin ? "account_replaced" : "origin_changed")
          : { state, ended: null };
      return {
        state: { status: "active", generation: replaced.state.generation + 1, scope },
        ended: replaced.ended,
      };
    }
  }
}

export type ClientSessionController = ReturnType<typeof createClientSessionController>;

/**
 * Stateful wrapper around {@link reduceClientSession}. `onScopeEnded` runs synchronously
 * once per ended scope, before listeners, so caches can cancel and discard the old
 * scope before any renderer observes the next state.
 */
export function createClientSessionController(
  options: { onScopeEnded?: (ended: EndedClientSession) => void } = {},
) {
  let state = initialClientSessionState;
  const listeners = new Set<(state: ClientSessionState) => void>();
  const dispatch = (event: ClientSessionEvent) => {
    const transition = reduceClientSession(state, event);
    if (transition.state === state) return false;
    state = transition.state;
    if (transition.ended) options.onScopeEnded?.(transition.ended);
    for (const listener of listeners) listener(state);
    return true;
  };
  return {
    state: () => state,
    generation: () => state.generation,
    /** The scope reads may populate right now, or null; pass as `currentScope`. */
    current: (): ClientSessionScope | null => (state.status === "active" ? state.scope : null),
    confirm: (scope: ClientSessionScope, confirmation: { generation?: number } = {}) =>
      dispatch({ type: "confirmed", scope, ...confirmation }),
    reject: () => dispatch({ type: "rejected" }),
    signOut: () => dispatch({ type: "signedOut" }),
    changeOrigin: (origin: string | null) => dispatch({ type: "originChanged", origin }),
    subscribe: (listener: (state: ClientSessionState) => void) => {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
  };
}
