import type { ConnectorAuthorizationOutcome } from "@personal-os/domain";
import { type Href, router } from "expo-router";
import { useEffect, useRef } from "react";
import { actionToast, dismissToast } from "../../components/action-toast";
import { useAuth } from "../auth/context";
import { connectionReturn, withoutConnectionReturn } from "./connection-return";

const providerName = (provider: ConnectorAuthorizationOutcome["provider"]) =>
  provider === "google" ? "Google" : provider === "x" ? "X" : "Account provider";

/** The confirmed result of a connector callback, as one toast's title and description. */
export function connectionOutcome(outcome: ConnectorAuthorizationOutcome): {
  connected: boolean;
  title: string;
  description: string;
} {
  const provider = providerName(outcome.provider);
  switch (outcome.status) {
    case "connected":
      return {
        connected: true,
        title: `${provider} connected`,
        description: "nohmi will keep this account up to date automatically.",
      };
    case "cancelled":
      return {
        connected: false,
        title: "Connection cancelled",
        description: "Nothing changed. Try again whenever you’re ready.",
      };
    case "expired":
      return {
        connected: false,
        title: "Connection link expired",
        description: "For your security, connection links expire. Start again to continue.",
      };
    case "permission_incomplete":
      return {
        connected: false,
        title: "Google needs permission",
        description:
          "Calendar and Mail need the permissions shown by Google. Start again and allow each selected service.",
      };
    case "failed":
      return {
        connected: false,
        title: `${provider} couldn’t connect`,
        description: outcome.retryable
          ? "The provider was temporarily unavailable. Your existing connection was not changed."
          : "Your existing connection was not changed. Start again to finish securely.",
      };
    default:
      return {
        connected: false,
        title: "Restart the connection",
        description: "This is taking longer than expected. Start again to finish securely.",
      };
  }
}

const pendingLimitMs = 30_000;
const pollMs = 1_000;

/**
 * The connector callback's return to `/setup` or Settings, Connections (D-12): one Sonner toast follows the attempt from
 * "confirming" to the outcome the server confirmed, then the address drops the callback's
 * parameters so a reload never repeats it. A pending attempt is re-read each second; after thirty
 * seconds, however long a request takes, the toast settles and later answers are ignored.
 */
export function useConnectionReturn(
  { pathname, search }: { pathname: string; search: string },
  onConnected: () => void,
  wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms)),
) {
  const { session } = useAuth();
  const handled = useRef(false);
  // The callback of the latest render, for an outcome that arrives after re-renders.
  const connected = useRef(onConnected);
  connected.current = onConnected;
  // biome-ignore lint/correctness/useExhaustiveDependencies: the entry's callback result, once.
  useEffect(() => {
    if (handled.current) return;
    handled.current = true;
    const back = connectionReturn(search);
    const clean = `${pathname}${withoutConnectionReturn(search)}`;
    if (clean !== `${pathname}${search}`) router.replace(clean as Href);
    if (!back) return;
    if (back.kind === "restart") {
      actionToast("Restart the connection").error(
        "That connection link is no longer available. Start a new connection to continue.",
      );
      return;
    }
    let live = true;
    let settled = false;
    const id = actionToast("Confirming your connection…").loading(
      "Checking the secure result with nohmi.",
    );
    /** Settles the toast once; whatever arrives afterwards (a late answer) is ignored. */
    const settle = (show: () => void) => {
      if (settled || !live) return false;
      settled = true;
      clearTimeout(deadline);
      show();
      return true;
    };
    // The limit runs on its own clock, so a request that never answers cannot hold the toast.
    const deadline = setTimeout(
      () =>
        settle(() =>
          actionToast("Restart the connection").error({
            id,
            description: "This is taking longer than expected. Start the connection again.",
          }),
        ),
      pendingLimitMs,
    );
    void (async () => {
      try {
        let outcome = await session.api().getConnectorAuthorizationAttempt(back.id);
        while (!settled && live && outcome.status === "pending") {
          await wait(pollMs);
          if (settled || !live) return;
          outcome = await session.api().getConnectorAuthorizationAttempt(back.id);
        }
        const view = connectionOutcome(outcome);
        settle(() => {
          if (view.connected) {
            actionToast(view.title).success({ id, description: view.description });
            connected.current();
          } else actionToast(view.title).error({ id, description: view.description });
        });
      } catch {
        settle(() =>
          actionToast("Restart the connection").error({
            id,
            description:
              "nohmi couldn’t confirm that connection. Start again; your existing account was not changed.",
          }),
        );
      }
    })();
    return () => {
      // Leaving mid-check must not strand the loading toast.
      if (!settled) dismissToast(id);
      live = false;
      clearTimeout(deadline);
    };
  }, []);
}
