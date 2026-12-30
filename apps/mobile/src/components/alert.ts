import { type AlertButton, Platform, Alert as SystemAlert } from "react-native";
import { keepPress } from "./feedback-store";
import { askOnWeb } from "./questions";

/**
 * The system alert, with an answer on the Mac and in the browser. React Native Web's own `Alert`
 * does nothing, so a button that opens it looks dead there; `askOnWeb` asks instead.
 */
export const Alert = {
  alert(title: string, message: string, buttons: AlertButton[]) {
    if (Platform.OS !== "web")
      return SystemAlert.alert(
        title,
        message,
        // An answer belongs to the button that asked, so its work and problems show there.
        buttons.map((button) =>
          button.onPress ? { ...button, onPress: keepPress(() => button.onPress?.()) } : button,
        ),
      );
    const accept = buttons.find((button) => button.style !== "cancel");
    const cancel = buttons.find((button) => button.style === "cancel");
    const yes = keepPress(() => accept?.onPress?.());
    askOnWeb({
      title,
      message,
      accept: accept?.text ?? "OK",
      cancel: cancel?.text ?? "Cancel",
      destructive: accept?.style === "destructive",
      answer: (accepted) => (accepted ? yes() : cancel?.onPress?.()),
    });
  },
};
