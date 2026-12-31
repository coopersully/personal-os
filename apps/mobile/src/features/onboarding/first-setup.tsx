import { Redirect, router } from "expo-router";
import { useEffect, useRef, useState } from "react";
import { useWorkspaceAccess } from "../../navigation/access";
import { useAuth } from "../auth/context";
import { setupDue } from "../auth/first-setup-due";
import { leaveSetup } from "../auth/first-setup-memory";
import { connectPath } from "../settings/connected-apps";
import { answeredBefore, setupOpened } from "./draft";
import { Setup } from "./setup";
import { useSetupSaves } from "./setup-saves";

/**
 * First setup on iPhone. No page waits for a save, so a failed one never keeps the person here. The
 * phone remembers that they left, and the account is told again at the next launch if it must be.
 */
export function FirstSetupScreen() {
  const { state, session } = useAuth();
  const full = useWorkspaceAccess().full;
  const { user } = state;
  const [due] = useState(() => full && setupDue(user));
  const [before] = useState(answeredBefore);
  const [startAt] = useState(user?.setup.currentStep ?? "welcome");
  const saves = useSetupSaves();
  const kept = useRef(user?.setup.selectedWorkspaces ?? []);
  const left = useRef(false);
  useEffect(setupOpened, []);
  if (!due || !user) return <Redirect href="/" />;
  return (
    <Setup
      key={user.id}
      user={user}
      startAt={startAt}
      before={before}
      openLabel="Open Today"
      onAnswer={(step, workspaces) => {
        kept.current = workspaces;
        saves.progress(step, workspaces);
      }}
      onOpen={() => {
        if (left.current) return;
        left.current = true;
        // On the phone at once, so closing nohmi while a save hangs does not bring setup back.
        void leaveSetup(session, user.id, "complete", async () =>
          (await saves.unsaved()) ? [...kept.current] : undefined,
        );
        router.replace("/");
      }}
      onAgent={(host) => router.push(connectPath(host))}
      onAdjust={() => router.push("/settings/connections")}
      onWidgets={() => router.push("/today-widgets")}
    />
  );
}
