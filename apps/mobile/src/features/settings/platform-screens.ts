import type { ComponentType } from "react";
import type { SettingsDestinationId } from "./navigation";

/** Settings that exist on one platform only; iPhone adds Widgets & Siri (platform-screens.ios). */
export const platformSettingsScreens: Partial<Record<SettingsDestinationId, ComponentType>> = {};
