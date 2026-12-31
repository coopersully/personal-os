import { router, useRootNavigationState, useSegments } from "expo-router";
import * as SecureStore from "expo-secure-store";
import { useEffect, useState } from "react";
import { useOccupied } from "../../components/open-modals";
import { useWorkspaceAccess } from "../../navigation/access";
import { workspaceApp } from "../../navigation/workspace-app";
import { useAuth } from "../auth/context";
import { setupDue } from "../auth/first-setup-due";
import { hasLeftSetup, shouldOpenFinanceSetup, shouldOpenSetup } from "../auth/first-setup-memory";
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
 * It opens only from a main page with no sheet over it and no one typing. An answer that arrives after the person has gone on to an editor
 * a sheet or another page is dropped, and iOS is asked again once a main page is clear.
 */
export function PermissionPrompt() {
  // Alerts, setup and the tour belong to the main app.
  return workspaceApp ? null : <Prompt />;
}

function Prompt() {
  const ready = !!useRootNavigationState()?.key;
  const main = useSegments()[0] === "(workspaces)";
  const clear = !useOccupied() && main;
  const { full: today, includes } = useWorkspaceAccess();
  // `asking` lasts until the permissions page closes. `unknown` tries again at the next main page.
  const [step, setStep] = useState<"check" | "asking" | "unknown" | "settled">("check");
  const [left, setLeft] = useState(false);
  useEffect(() => {
    if (main) return;
    setLeft(true);
    setStep((now) => (now === "unknown" ? "check" : now));
  }, [main]);
  useEffect(() => {
    if (!ready || !clear || step !== "check") return;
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
  }, [ready, clear, step, today]);
  const settled = step === "settled" || step === "unknown" || (step === "asking" && left);
  // Setup comes after permissions, and the tour after both.
  const { state, session } = useAuth();
  const user = state.user;
  const finances = !today && includes("finances");
  const due = setupDue(user) && (today || finances);
  const owner = user?.id;
  const open = ready && clear && settled;
  // Whose setup was looked at in this run, and whether its page opened. It opens once at most.
  const [setup, setSetup] = useState<{ owner: string; opened: boolean } | null>(null);
  const looked = !!owner && setup?.owner === owner;
  useEffect(() => {
    if (!open || !due || looked || !owner) return;
    let live = true;
    const decide = (opened: boolean) => {
      if (!live) return;
      setSetup({ owner, opened });
      if (opened) router.push(finances ? "/finance-setup" : "/first-setup");
    };
    (finances ? shouldOpenFinanceSetup : shouldOpenSetup)(session, owner).then(decide, () =>
      // Offline: an existing account must not be sent into setup, so the next launch looks again.
      decide(false),
    );
    return () => {
      live = false;
    };
  }, [open, due, looked, finances, owner, session]);
  const held = due && (!looked || (setup.opened && !finances && !hasLeftSetup(owner)));
  return <FirstTour ready={open && !held} />;
}
