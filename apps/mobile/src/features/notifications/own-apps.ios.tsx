import { workspaceAppNames, workspaceAppSchema, workspaceAppScheme } from "@personal-os/domain";
import * as SecureStore from "expo-secure-store";
import { createContext, type PropsWithChildren, useContext, useEffect, useState } from "react";
import { AppState, Linking } from "react-native";
import { actionToast } from "../../components/action-toast";
import { type WorkspaceApp, workspaceApp } from "../../navigation/workspace-app";
import { useAuth } from "../auth/context";
import { phoneId } from "./installation";

const apps = workspaceAppSchema.options;
const Context = createContext<readonly WorkspaceApp[] | null>(null);
const key = (owner: string) => `personal-os.own-apps.v1.${owner}`;

async function installedApps() {
  const there = await Promise.all(
    apps.map((app) =>
      Linking.canOpenURL(`${workspaceAppScheme(app)}://`).then(
        (yes) => yes,
        () => false,
      ),
    ),
  );
  return apps.filter((_app, index) => there[index]);
}

/**
 * Which workspace apps on this iPhone show their own alerts, so nohmi leaves those to them. iOS says
 * what is installed and the server what is allowed to alert; the last answer holds while offline.
 */
export function OwnAppsProvider({ children }: PropsWithChildren) {
  const { state, session } = useAuth();
  const owner = state.status === "signedIn" ? state.user.id : null;
  const epoch = session.epoch();
  const [own, setOwn] = useState<readonly WorkspaceApp[] | null>(workspaceApp ? [] : null);
  useEffect(() => {
    if (workspaceApp) return;
    setOwn(null);
    if (!owner) return;
    let live = true;
    const current = () => live && session.epoch() === epoch;
    const show = (next: readonly WorkspaceApp[]) =>
      setOwn((now) => (now && String(now) === String(next) ? now : next));
    let asked = 0;
    let answered = 0;
    async function refresh(id: string) {
      const installed = await installedApps();
      const saved = (await SecureStore.getItemAsync(key(id)).catch(() => null)) ?? "";
      const known = installed.filter((app) => saved.split(",").includes(app));
      if (!current()) return;
      show(known);
      // Also with none: one deleted before nohmi ever saw it may still be registered.
      const phone = await phoneId();
      // Counted as it is sent: looking around the iPhone takes one refresh longer than another.
      const turn = ++asked;
      const answer = await session.api().updateNativePushPhone(phone, { installed });
      // An answer that was overtaken by a later one says nothing new.
      if (!current() || turn < answered) return;
      answered = turn;
      show(answer.apps);
      await SecureStore.setItemAsync(key(id), answer.apps.join(","));
    }
    // A failure keeps the last answer and tries again when nohmi is next opened.
    const run = () => void refresh(owner).catch(() => {});
    run();
    const listener = AppState.addEventListener("change", (next) => {
      if (next === "active") run();
    });
    return () => {
      live = false;
      listener.remove();
    };
  }, [owner, epoch, session]);
  return <Context.Provider value={own}>{children}</Context.Provider>;
}

export const useOwnApps = () => useContext(Context);

/** Each app holds its own switch, so nohmi opens it there. */
export function openOwnAppSettings(app: WorkspaceApp) {
  void Linking.openURL(`${workspaceAppScheme(app)}://settings/${app}`).catch(() =>
    actionToast(`Couldn’t open ${workspaceAppNames[app]}`).error("Open it from your Home Screen."),
  );
}
