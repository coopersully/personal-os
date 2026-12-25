import { nightStart } from "./agent-activity";
import { useSettingsResource } from "./data";

/** What every agent did since the evening, and which are on. */
export const useAgentOverview = () =>
  useSettingsResource("agent-overview", (api) =>
    api.getAgentOverview(nightStart(new Date()).toISOString()),
  );
