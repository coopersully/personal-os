import { Asset } from "expo-asset";
import { workspaceMenuAssets } from "../../components/workspace-menu-assets";

export const workspaceAlertNames = {
  tasks: "Tasks",
  finances: "Finances",
  calendar: "Calendar",
  mail: "Mail",
  index: "Today",
};

export type NotificationWorkspace = keyof typeof workspaceAlertNames;

export async function workspaceAlertAppearance(workspace: NotificationWorkspace) {
  const asset = Asset.fromModule(workspaceMenuAssets[`light-${workspace}-filled`]);
  let url: string | null = null;
  try {
    url = (await asset.downloadAsync()).localUri;
  } catch {
    // A missing thumbnail must not prevent a due alert.
  }
  return {
    title: workspaceAlertNames[workspace],
    sound: `${workspace}.wav`,
    threadIdentifier: `personal-os-${workspace}`,
    attachments: url ? [{ identifier: workspace, url, type: null }] : [],
  };
}
