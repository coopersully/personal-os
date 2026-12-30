import { useEffect } from "react";
import type { ModalProps } from "react-native";
import { InGroup } from "./forms/in-group";
import { HeaderRoom } from "./header-room";
import { trackModal } from "./open-modals";
import { Sheet } from "./sheet";
import { WorkspaceHeaderInset } from "./workspace-header-inset";

/**
 * React Native's Modal, counted while it is open. A modal doesn't change the route, so this is how
 * the permissions page and the tour know to wait. Use it for every sheet, menu and dialog.
 */
export function Modal(props: ModalProps) {
  const open = props.visible !== false;
  useEffect(() => (open ? trackModal() : undefined), [open]);
  return (
    // Neither header of the page behind is above a modal.
    <WorkspaceHeaderInset value={0}>
      <HeaderRoom value={0}>
        <InGroup value={false}>
          <Sheet {...props} />
        </InGroup>
      </HeaderRoom>
    </WorkspaceHeaderInset>
  );
}
