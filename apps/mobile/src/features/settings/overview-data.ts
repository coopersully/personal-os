import { nightStart } from "./agent-activity";
import { useSettingsResource } from "./data";

/** What every agent did since the evening, and which are on. */
export const useAgentOverview = () =>
  useSettingsResource("agent-overview", (api) =>
    api.getAgentOverview(nightStart(new Date()).toISOString()),
  );

/** Every app and key that can reach nohmi. */
export const useConnectedApps = () =>
  useSettingsResource("connected-apps", (api) => api.listConnectedApps());
