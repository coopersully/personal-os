import { ApiClientError, type PersonalOsApiClient } from "@personal-os/api-client";
import { cloudStoragePath, type FinishConnectionInput } from "@personal-os/domain";
import { type Href, router } from "expo-router";
import { actionToast, dismissToast } from "../../components/action-toast";
import { connectionReturn } from "../settings/connection-return";
import { connectionOutcome } from "../settings/use-connection-return";

const pollMs = 1_000;
const pendingReads = 30;

/** Finishes a sign-in this app started at a provider, over whatever page is open. */
export async function finishConnection(
  api: Pick<PersonalOsApiClient, "finishConnection" | "getConnectorAuthorizationAttempt">,
  answer: FinishConnectionInput,
  changed: () => void,
  /** False once a newer link replaced this one: the result is still said, but no page opens. */
  current: () => boolean,
  wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms)),
) {
  const id = actionToast("Finishing your connection…").loading();
  let finished = false;
  try {
    const { pathname, search } = new URL(
      await api.finishConnection(answer),
      "https://nohmi.invalid",
    );
    finished = true;
    changed();
    if (pathname === cloudStoragePath) {
      const connected = new URLSearchParams(search).has("connected");
      if (!current()) {
        if (connected) actionToast("Storage connected").unseen({ id });
        else
          actionToast("Couldn’t connect the storage account").error({
            id,
            description: "Start it again in Settings, under Cloud storage.",
          });
        return;
      }
      // The page itself says what went wrong, and shows a storage account once it is there.
      if (connected) actionToast("Storage connected").success({ id });
      else dismissToast(id);
      router.navigate(`${pathname}${search}` as Href);
      return;
    }
    const back = connectionReturn(search);
    if (back?.kind !== "attempt") throw new Error("The connection has no result.");
    let outcome = await api.getConnectorAuthorizationAttempt(back.id);
    for (let reads = 1; outcome.status === "pending" && reads < pendingReads; reads += 1) {
      await wait(pollMs);
      outcome = await api.getConnectorAuthorizationAttempt(back.id);
    }
    if (outcome.status === "pending") throw new Error("The connection is still finishing.");
    const view = connectionOutcome(outcome);
    const toast = actionToast(view.title);
    if (view.connected) toast.unseen({ id, description: view.description });
    else toast.error({ id, description: view.description });
  } catch (error) {
    // Only a refusal proves nothing was connected; a lost answer can hide a finished connection.
    if (!finished && error instanceof ApiClientError && error.status === 404)
      actionToast("Couldn’t finish the connection").error({
        id,
        description: "Nothing was connected. Start it again from this app.",
      });
    else
      actionToast("Couldn’t confirm the connection").error({
        id,
        description: "Look for the account in Settings before you start again.",
      });
  }
}
