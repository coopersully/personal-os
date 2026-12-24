import { useEffect } from "react";
import { type ModalProps, Modal as NativeModal } from "react-native";
import { trackModal } from "./open-modals";

/**
 * React Native's Modal, counted while it is open. A modal doesn't change the route, so this is how
 * the permissions page and the tour know to wait. Use it for every sheet, menu and dialog.
 */
export function Modal(props: ModalProps) {
  const open = props.visible !== false;
  useEffect(() => (open ? trackModal() : undefined), [open]);
  return <NativeModal {...props} />;
}
