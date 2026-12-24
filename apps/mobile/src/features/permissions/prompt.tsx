import { router, useRootNavigationState, useSegments } from "expo-router";
import * as SecureStore from "expo-secure-store";
import { useEffect, useState } from "react";
import { useWorkspaceAccess } from "../../navigation/access";
import { FirstTour } from "../auth/first-tour";
import { type PendingPermissions, pendingPermissions } from "./device";

const askedKey = "personal-os.device-permissions.v1";
export const rememberAsked = () => SecureStore.setItemAsync(askedKey, "asked");

/** Location serves the weather on Today, so an account without Today is never asked for it. */
export async function permissionsToAsk(today: boolean): Promise<PendingPermissions> {
  const pending = await pendingPermissions();
  return { ...pending, location: today && pending.location };
}

/**
 * Opens the permissions page once for a signed-in person iOS has not asked yet. Notifications are
 * asked again after a reinstall, which clears iOS's answer. Location is not: "Allow Once" clears
 * it at every launch, and the page must not come back each time.
 *
 * It opens only from a main page. An answer that arrives after the person has gone on to an editor
 * or another page is dropped, and the next main page they reach asks iOS again.
 */
export function PermissionPrompt() {
  const ready = !!useRootNavigationState()?.key;
  const main = useSegments()[0] === "(workspaces)";
  const today = useWorkspaceAccess().full;
  // `asking` lasts until the permissions page closes. `unknown` tries again at the next main page.
  const [step, setStep] = useState<"check" | "asking" | "unknown" | "settled">("check");
  const [left, setLeft] = useState(false);
  useEffect(() => {
    if (main) return;
    setLeft(true);
    setStep((now) => (now === "unknown" ? "check" : now));
  }, [main]);
  useEffect(() => {
    if (!ready || !main || step !== "check") return;
    let live = true;
    void Promise.all([permissionsToAsk(today), SecureStore.getItemAsync(askedKey)])
      .then(([pending, asked]) => {
        if (!live) return;
        if (pending.notifications || (pending.location && !asked)) {
          setLeft(false);
          setStep("asking");
          router.push("/permissions");
        } else setStep("settled");
      })
      // Nothing was asked for, so there is nothing to report.
      .catch(() => {
        if (live) setStep("unknown");
      });
    return () => {
      live = false;
    };
  }, [ready, main, step, today]);
  const settled = step === "settled" || step === "unknown" || (step === "asking" && left);
  return <FirstTour ready={ready && main && settled} />;
}
