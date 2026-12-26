import type { PersonalOsApiClient } from "@personal-os/api-client";
import { cloudStoragePath, type FinishConnectionInput } from "@personal-os/domain";
import { type Href, router } from "expo-router";
import { actionToast, dismissToast } from "../../components/action-toast";
import { connectionReturn } from "../settings/connection-return";
import { connectionOutcome } from "../settings/use-connection-return";

/** Finishes a sign-in this app started at a provider, over whatever page is open. */
export async function finishConnection(
  api: Pick<PersonalOsApiClient, "finishConnection" | "getConnectorAuthorizationAttempt">,
  answer: FinishConnectionInput,
  changed: () => void,
) {
  const id = actionToast("Finishing your connection…").loading();
  try {
    const { pathname, search } = new URL(
      await api.finishConnection(answer),
      "https://nohmi.invalid",
    );
    changed();
    if (pathname === cloudStoragePath) {
      // The page itself says what went wrong, and shows a storage account once it is there.
      if (new URLSearchParams(search).has("connected"))
        actionToast("Storage connected").success({ id });
      else dismissToast(id);
      router.navigate(`${pathname}${search}` as Href);
      return;
    }
    const back = connectionReturn(search);
    if (back?.kind !== "attempt") throw new Error("The connection has no result.");
    const view = connectionOutcome(await api.getConnectorAuthorizationAttempt(back.id));
    const toast = actionToast(view.title);
    if (view.connected) toast.success({ id, description: view.description });
    else toast.error({ id, description: view.description });
  } catch {
    actionToast("Couldn’t finish the connection").error({
      id,
      description: "Nothing was connected. Start it again from this app.",
    });
  }
}
