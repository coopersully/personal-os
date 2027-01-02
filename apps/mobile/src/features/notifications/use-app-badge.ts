import * as Notifications from "expo-notifications";
import { useEffect } from "react";
import { AppState } from "react-native";
import { workspaceApp } from "../../navigation/workspace-app";
import { useAuth } from "../auth/context";
import { onAnswer } from "../decisions/decision-finish";
import { onAlertChoices } from "./events";
import { installationId } from "./installation";

/** Long enough for a run of answers to be saved, short enough to be right on leaving the app. */
const settleMs = 4_000;

/**
 * Keeps the number on this app's icon in step while it is open: on opening, after an answer and on
 * leaving. The server keeps it while the app is closed. iOS shows it only where that is allowed.
 */
export function useAppBadge(owner: string | null, signedOut: boolean) {
  const { session } = useAuth();
  useEffect(() => {
    if (signedOut) void Notifications.setBadgeCountAsync(0).catch(() => {});
  }, [signedOut]);
  useEffect(() => {
    if (!owner) return;
    const epoch = session.epoch();
    let live = true;
    let timer: ReturnType<typeof setTimeout> | undefined;
    let asked = 0;
    async function refresh() {
      clearTimeout(timer);
      timer = undefined;
      const turn = ++asked;
      const { badge } = await session.api().refreshAppBadge({
        installationId: await installationId(),
        ...(workspaceApp && { app: workspaceApp }),
      });
      // Overtaken by a later count, or another account by now.
      if (live && turn === asked && session.epoch() === epoch)
        await Notifications.setBadgeCountAsync(badge);
    }
    // Offline the icon keeps its last number, and the next opening counts again.
    const run = () => void refresh().catch(() => {});
    const soon = () => {
      clearTimeout(timer);
      timer = setTimeout(run, settleMs);
    };
    run();
    const app = AppState.addEventListener("change", (state) => {
      if (state === "active") run();
      // Only for an answer that is still waiting to be counted.
      else if (state === "background" && timer) run();
    });
    const stopAnswers = onAnswer(soon);
    const stopChoices = onAlertChoices(run);
    return () => {
      live = false;
      clearTimeout(timer);
      app.remove();
      stopAnswers();
      stopChoices();
    };
  }, [owner, session]);
}
