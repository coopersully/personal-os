import type { ComponentType } from "react";
import { PhoneActivityScreen } from "./activity-phone";
import { AgentsOverviewScreen } from "./agents-overview";
import type { SettingsDestinationId } from "./navigation";
import { PhoneTextingScreen } from "./texting-chat";
import { WidgetsSettingsScreen } from "./widgets";

/** Widgets and Siri exist only on iPhone, and these pages have a layout of their own there. */
export const platformSettingsScreens: Partial<Record<SettingsDestinationId, ComponentType>> = {
  activity: PhoneActivityScreen,
  agents: AgentsOverviewScreen,
  texting: PhoneTextingScreen,
  widgets: WidgetsSettingsScreen,
};
