import { View } from "react-native";
import { useTheme, workspaceColor } from "../theme";
import { Icon, type IconName } from "./icons";
import type { SettingsWorkspace } from "./settings-accent";
export function WorkspaceMark({
  workspace,
  icon = workspace,
}: {
  workspace: SettingsWorkspace;
  icon?: IconName;
}) {
  const t = useTheme();
  return (
    <View
      style={{
        width: 32,
        height: 32,
        borderRadius: 8,
        flexShrink: 0,
        alignItems: "center",
        justifyContent: "center",
        backgroundColor: `${workspaceColor(t, workspace)}18`,
      }}
    >
      <Icon name={icon} color={workspaceColor(t, workspace)} size={22} />
    </View>
  );
}
