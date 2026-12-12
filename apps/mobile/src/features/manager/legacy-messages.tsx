import type { DecisionWorkspace } from "@personal-os/client-features/navigation";
import { type Href, Redirect, useLocalSearchParams } from "expo-router";

type Params = Readonly<Record<string, string | string[] | undefined>>;

/**
 * The canonical conversation location for a legacy manager bookmark (inventory B-3, W-15).
 * `/agent-chat` is the same conversation; `/{workspace}/messages` names its workspace, which
 * replaces any `workspace` key, as the web redirect always did. Other keys are kept.
 */
export function legacyMessagesHref(params: Params, workspace?: DecisionWorkspace): Href {
  const kept: Record<string, string | string[]> = {};
  for (const [key, value] of Object.entries(params))
    if (value !== undefined && !(workspace && key === "workspace")) kept[key] = value;
  if (workspace) kept.workspace = workspace;
  return { pathname: "/messages", params: kept } as Href;
}

export function LegacyMessagesRedirect({ workspace }: { workspace?: DecisionWorkspace }) {
  return <Redirect href={legacyMessagesHref(useLocalSearchParams(), workspace)} />;
}
