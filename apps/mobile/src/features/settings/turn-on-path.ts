import type { HostedAgentKey } from "@personal-os/domain";
import type { Href } from "expo-router";

/** The page that turns agents on, or changes how often one runs. */
export const turnOnPath = (agents: readonly HostedAgentKey[]) =>
  `/settings/agents/turn-on?agents=${agents.join(",")}` as Href;
