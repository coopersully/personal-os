import { Redirect, Stack, useLocalSearchParams } from "expo-router";
import type { ComponentType } from "react";
import { workspaceApp } from "../../navigation/workspace-app";
import { GoalsSettingsScreen } from "../goals/settings";
import { MemoryScreen } from "../knowledge/screen";
import { RitualsSettingsScreen } from "../rituals/settings";
import { FriendsSettingsScreen } from "../sharing/friends";
import { ActivitySettingsScreen } from "./activity";
import { AgentsDeskScreen } from "./agents-overview";
import { CloudStorageScreen } from "./cloud-storage";
import { ConnectionsSettingsScreen } from "./connections";
import { DevicesScreen } from "./devices";
import { GuideScreen } from "./guide";
import { findSettingsDestination, type SettingsDestinationId } from "./navigation";
import { NotificationsSettingsScreen } from "./notifications";
import { platformSettingsScreens } from "./platform-screens";
import { ProfileSettingsScreen } from "./profile";
import { SecuritySettingsScreen } from "./security";
import { TextingSettingsScreen } from "./texting";
import {
  CalendarSettingsScreen,
  FinanceSettingsScreen,
  MailSettingsScreen,
  TaskSettingsScreen,
} from "./workspaces";

/** Only working native screens are registered; missing destinations stay out of the root. */
export const settingsScreens: Partial<Record<SettingsDestinationId, ComponentType>> = {
  tasks: TaskSettingsScreen,
  profile: ProfileSettingsScreen,
  security: SecuritySettingsScreen,
  friends: FriendsSettingsScreen,
  activity: ActivitySettingsScreen,
  goals: GoalsSettingsScreen,
  memory: MemoryScreen,
  rituals: RitualsSettingsScreen,
  mail: MailSettingsScreen,
  calendar: CalendarSettingsScreen,
  finances: FinanceSettingsScreen,
  agents: AgentsDeskScreen,
  devices: DevicesScreen,
  "cloud-storage": CloudStorageScreen,
  connections: ConnectionsSettingsScreen,
  notifications: NotificationsSettingsScreen,
  texting: TextingSettingsScreen,
  guide: GuideScreen,
  // Screens for one platform only, such as Widgets & Siri on iPhone.
  ...platformSettingsScreens,
};
export function SettingsScreen() {
  const { section } = useLocalSearchParams<{ section: string }>();
  const destination = findSettingsDestination(section);
  const Screen = destination && settingsScreens[destination.id];
  if (!destination || !Screen) return <Redirect href="/settings" />;
  return (
    <>
      <Stack.Screen
        options={{ title: workspaceApp === destination.id ? "Settings" : destination.label }}
      />
      <Screen />
    </>
  );
}
