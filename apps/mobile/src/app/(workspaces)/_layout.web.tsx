import { Navigator } from "expo-router";
import { useContext } from "react";
import { WorkspaceAddButton } from "../../components/workspace-add-button";
import { WebWorkspaceActive, WebWorkspaceSlot } from "../../navigation/web-workspace-slot";

export default function BrowserWorkspaces() {
  const active = useContext(WebWorkspaceActive);
  return (
    <Navigator>
      <WebWorkspaceSlot groups={["calendar", "finances", "mail", "notes", "tasks"]} />
      {active && <WorkspaceAddButton browserOwnsTaskCapture />}
    </Navigator>
  );
}
