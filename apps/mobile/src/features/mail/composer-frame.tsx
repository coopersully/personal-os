import type { ReactNode } from "react";
import { Modal } from "../../components/modal";

export type ComposerFrameProps = {
  /** What the composer is writing, read as the dialog's name. */
  title: string;
  /** Whether a swipe may close the sheet: false while typed text is unsaved or a write runs. */
  dismissible: boolean;
  /** Asks to close; the composer decides whether typed text must be confirmed first. */
  onRequestClose: () => void;
  children: ReactNode;
};

/**
 * The composer on iPhone: a native page sheet over the screen that opened it. A swipe closes it
 * only when nothing typed would be lost; otherwise the close control asks first.
 */
export function ComposerFrame({ dismissible, onRequestClose, children }: ComposerFrameProps) {
  return (
    <Modal
      visible
      animationType="slide"
      presentationStyle="pageSheet"
      allowSwipeDismissal={dismissible}
      onRequestClose={onRequestClose}
    >
      {children}
    </Modal>
  );
}
