import { workspaceAccess } from "@personal-os/client-features/navigation";
import { type Href, Redirect } from "expo-router";
import type { ReactElement } from "react";
import { useAuth } from "../features/auth/context";
import { opensTour } from "./tour-access";

/** What the signed-in account may open. */
export const useWorkspaceAccess = () => workspaceAccess(useAuth().state.user);

type ScreenRoute = { name: string; params?: object | undefined };

/** The location a stack's screen shows: its file name under `parent`, with its parameters filled in. */
export function routeLocation(parent: string, { name, params = {} }: ScreenRoute) {
  const value = (key: string) => {
    const found = (params as Record<string, unknown>)[key];
    return typeof found === "string" ? encodeURIComponent(found) : "";
  };
  const path = `${parent}/${name}`
    .replace(/\[([^\]]+)\]/g, (_match, key: string) => value(key))
    .replace(/\/index$/, "");
  // Guidance is one screen for every workspace; its parameter says which.
  return name === "guidance" ? `${path}?domain=${value("domain")}` : path || "/today";
}

function GrantedScreen({ location, children }: { location: string; children: ReactElement }) {
  const access = useWorkspaceAccess();
  return access.opens(location) || opensTour(location) ? (
    children
  ) : (
    <Redirect href={access.home as Href} />
  );
}

/**
 * A native stack's `screenLayout`: a screen the account cannot open never mounts, so nothing reads
 * a workspace it was not granted. A saved link, a notification or a stale route lands at home.
 */
export const grantedScreens =
  (parent = "") =>
  ({ route, children }: { route: ScreenRoute; children: ReactElement }) =>
    // Groups hold other screens, which are checked where they are declared.
    route.name.startsWith("(") || route.name === "sign-in" ? (
      children
    ) : (
      <GrantedScreen location={routeLocation(parent, route)}>{children}</GrantedScreen>
    );
