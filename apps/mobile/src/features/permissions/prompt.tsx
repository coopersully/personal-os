import { router, useRootNavigationState, useSegments } from "expo-router";
import * as SecureStore from "expo-secure-store";
import { useEffect, useState } from "react";
import { useOccupied } from "../../components/open-modals";
import { useWorkspaceAccess } from "../../navigation/access";
import { workspaceApp } from "../../navigation/workspace-app";
import { useAuth } from "../auth/context";
import { setupDue } from "../auth/first-setup-due";
import {
  rememberSetupOpened,
  shouldOpenFinanceSetup,
  shouldOpenSetup,
} from "../auth/first-setup-memory";
import { setupOpened, useJustMade } from "../onboarding/draft";
import { type PendingPermissions, pendingPermissions } from "./device";

const askedKey = "personal-os.device-permissions.v1";
export const rememberAsked = () => SecureStore.setItemAsync(askedKey, "asked");

/** Location serves the weather on Today, so an account without Today is never asked for it. */
export async function permissionsToAsk(today: boolean): Promise<PendingPermissions> {
  const pending = await pendingPermissions();
  return { ...pending, location: today && pending.location };
}

/**
 * What opens by itself over a main page, one at a time: a new account's first setup, which asks for
 * permissions on its way, and then the permissions page for whatever iOS has still not asked.
 * Notifications are asked again after a reinstall, which clears iOS's answer. Location is not:
 * "Allow Once" clears it at every launch, and the page must not come back each time.
 *
 * Either opens only from a main page with no sheet over it and no one typing. An answer that
 * arrives after the person has gone on to an editor, a sheet or another page is dropped, and iOS is
 * asked again once a main page is clear.
 */
export function PermissionPrompt() {
  // Notes has nothing to alert about. Setup and the tour belong to nohmi.
  return workspaceApp === "notes" ? null : <Prompt />;
}

function Prompt() {
  const ready = !!useRootNavigationState()?.key;
  const main = useSegments()[0] === "(workspaces)";
  const clear = !useOccupied() && main;
  const { full, includes } = useWorkspaceAccess();
  const today = full && !workspaceApp;
  const { state, session } = useAuth();
  const user = state.user;
  const owner = user?.id;
  const finances = !today && includes("finances");
  const due = !workspaceApp && setupDue(user) && (today || finances);
  const justMade = useJustMade();
  // Whose setup was looked at in this run. It opens once at most.
  const [looked, setLooked] = useState<string | null>(null);
  const settled = !due || looked === owner;
  // Setup is on its way over this page.
  const [opening, setOpening] = useState(false);
  useEffect(() => {
    if (!ready || !clear || settled || !owner) return;
    let live = true;
    const decide = (opens: boolean) => {
      if (!live) return;
      setLooked(owner);
      setOpening(opens);
      if (opens) router.push(finances ? "/finance-setup" : "/first-setup");
      if (!opens || finances) setupOpened();
    };
    if (justMade && today) {
      // Nothing to look up: this account was made a moment ago.
      void rememberSetupOpened(owner);
      decide(true);
      return;
    }
    (finances ? shouldOpenFinanceSetup : shouldOpenSetup)(session, owner).then(decide, () =>
      // Offline: an existing account must not be sent into setup, so the next launch looks again.
      decide(false),
    );
    return () => {
      live = false;
    };
  }, [ready, clear, settled, justMade, today, finances, owner, session]);
  // `unknown` tries again at the next main page.
  const [step, setStep] = useState<"check" | "unknown" | "done">("check");
  useEffect(() => {
    if (main) return;
    setOpening(false);
    setStep((now) => (now === "unknown" ? "check" : now));
  }, [main]);
  useEffect(() => {
    if (!ready || !clear || !settled || opening || step !== "check") return;
    let live = true;
    void Promise.all([permissionsToAsk(today), SecureStore.getItemAsync(askedKey)])
      .then(([pending, asked]) => {
        if (!live) return;
        setStep("done");
        if (pending.notifications || (pending.location && !asked)) router.push("/permissions");
      })
      // Nothing was asked for, so there is nothing to report.
      .catch(() => {
        if (live) setStep("unknown");
      });
    return () => {
      live = false;
    };
  }, [ready, clear, settled, opening, step, today]);
  return null;
}
