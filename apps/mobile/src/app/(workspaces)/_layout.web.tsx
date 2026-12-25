import { Navigator } from "expo-router";
import { useContext } from "react";
import { WorkspaceAddButton } from "../../components/workspace-add-button";
import { WebShellOwnsCapture } from "../../navigation/web-shell-capture";
import { WebWorkspaceActive, WebWorkspaceSlot } from "../../navigation/web-workspace-slot";

export default function BrowserWorkspaces() {
  const active = useContext(WebWorkspaceActive);
  const shellOwnsCapture = useContext(WebShellOwnsCapture);
  return (
    <Navigator>
      <WebWorkspaceSlot groups={["finances", "mail", "tasks"]} />
      {active && !shellOwnsCapture && <WorkspaceAddButton browserOwnsTaskCapture />}
    </Navigator>
  );
}
