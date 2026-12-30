import { workspaceAccess } from "@personal-os/client-features/navigation";
import {
  type AccountSetupStep,
  type AccountSetupWorkspace,
  finishConnectionPath,
  type User,
} from "@personal-os/domain";
import { useQueryClient } from "@tanstack/react-query";
import { useEffect, useRef, useState } from "react";
import { actionToast } from "../../components/action-toast";
import { useAuth } from "../auth/context";
import { answeredBefore, setupOpened } from "../onboarding/draft";
import { Setup } from "../onboarding/setup";
import { useSetupSaves } from "../onboarding/setup-saves";
import { setupSourcesKey } from "../onboarding/sources";
import { connectPath } from "../settings/connected-apps";
import { useConnectionReturn } from "../settings/use-connection-return";
import { receiveDesktopActions } from "./desktop-host";
import { shellNavigate } from "./navigate";
import { isReplay, readSetupReplay, setupExit, writeSetupReplay } from "./setup-steps";

/**
 * First setup in a browser and on a Mac. The account remembers each answer, so a reload or Google's
 * return carries on where it was. From Settings (`?replay=1`) a finished account goes through it
 * again, and only its workspaces are saved.
 */
export function AccountSetupScreen({ user, search }: { user: User; search: string }) {
  const { session } = useAuth();
  const client = useQueryClient();
  const access = workspaceAccess(user);
  const saves = useSetupSaves();
  const [before] = useState(answeredBefore);
  const [replaying] = useState(() => isReplay(user, search));
  const [startAt] = useState<AccountSetupStep>(() => {
    if (!replaying) return user.setup.currentStep;
    const asked = new URLSearchParams(search).get("replay") === "1";
    return (!asked && readSetupReplay(user.id)) || "welcome";
  });
  const kept = useRef<AccountSetupWorkspace[]>(user.setup.selectedWorkspaces);
  const [leaving, setLeaving] = useState<string | null>(null);
  useEffect(setupOpened, []);
  useEffect(() => {
    if (replaying) writeSetupReplay(user.id, startAt);
  }, [replaying, startAt, user.id]);
  useConnectionReturn(
    { pathname: "/setup", search },
    () => void client.invalidateQueries({ queryKey: setupSourcesKey(user.id) }),
  );
  // Google can send the person back to a browser that is not signed in, which returns here.
  useEffect(
    () =>
      receiveDesktopActions({
        run: (action) => {
          if (action.action === "open" && action.path.startsWith(finishConnectionPath))
            shellNavigate(action.path);
        },
        failed: () => {},
      }),
    [],
  );
  // Leave only once the saved account says setup is over, or the shell would send it back.
  const finished = user.setup.status === "complete" || user.setup.status === "dismissed";
  useEffect(() => {
    if (!leaving || !finished) return;
    if (replaying) writeSetupReplay(user.id, null);
    shellNavigate(leaving, { replace: true });
  }, [leaving, finished, replaying, user.id]);

  const finish = async (destination: string) => {
    const id = actionToast("Opening…").loading();
    try {
      // An answer that never arrived goes first: saving it later would reopen a finished setup.
      if (await saves.unsaved())
        await saves.send(
          replaying
            ? { action: "preferences", selectedWorkspaces: kept.current }
            : { action: "progress", currentStep: "ready", selectedWorkspaces: kept.current },
        );
      if (!replaying) {
        await saves.send({ action: "complete" });
        // Setup asked what Today's own first questions would.
        if (access.full)
          void session
            .api()
            .recordTodaySetupStep("completed")
            .catch(() => {});
      }
      actionToast("Setup finished").success({ id });
      setLeaving(destination);
    } catch {
      actionToast("Couldn’t finish setup").error({
        id,
        description: "Check your connection and try again.",
      });
    }
  };
  return (
    <Setup
      user={user}
      startAt={startAt}
      before={before}
      openLabel={replaying ? "Done" : access.full ? "Open Today" : "Open Finances"}
      onAnswer={(step, workspaces) => {
        kept.current = workspaces;
        if (!replaying) return saves.progress(step, workspaces);
        saves.preferences(workspaces);
        writeSetupReplay(user.id, step);
      }}
      onOpen={() => finish(setupExit(replaying, undefined, access))}
      onAgent={(host) => finish(connectPath(host) as string)}
      onClose={
        replaying
          ? () => {
              writeSetupReplay(user.id, null);
              shellNavigate(setupExit(true, undefined, access), { replace: true });
            }
          : undefined
      }
    />
  );
}
