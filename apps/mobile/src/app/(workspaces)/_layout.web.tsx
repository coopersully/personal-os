import { Navigator } from "expo-router";
import { WebWorkspaceSlot } from "../../navigation/web-workspace-slot";

export default function BrowserWorkspaces() {
  return (
    <Navigator>
      <WebWorkspaceSlot groups={["finances", "mail", "tasks"]} />
    </Navigator>
  );
}
