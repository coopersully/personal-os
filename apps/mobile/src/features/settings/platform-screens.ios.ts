import type { ComponentType } from "react";
import type { SettingsDestinationId } from "./navigation";
import { WidgetsSettingsScreen } from "./widgets";

/** Widgets and Siri exist only on iPhone. */
export const platformSettingsScreens: Partial<Record<SettingsDestinationId, ComponentType>> = {
  widgets: WidgetsSettingsScreen,
};
