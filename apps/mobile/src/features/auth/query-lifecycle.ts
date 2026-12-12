import { focusManager } from "@tanstack/react-query";
import { AppState, type AppStateStatus } from "react-native";

type AppStateSource = {
  addEventListener(type: "change", listener: (state: AppStateStatus) => void): { remove(): void };
};
type FocusManagerLike = {
  setEventListener(setup: (setFocused: (focused?: boolean) => void) => () => void): void;
};

/** TanStack focus listener driven by the app's foreground state. */
export function appStateFocusListener(appState: AppStateSource) {
  return (setFocused: (focused?: boolean) => void) => {
    const subscription = appState.addEventListener("change", (state) =>
      setFocused(state === "active"),
    );
    return () => subscription.remove();
  };
}

/**
 * Maps iPhone foreground and background to TanStack Query focus, so stale active reads
 * refresh on return and intervals pause in the background. Native only: the native
 * AuthProvider binds it; the Expo web host keeps TanStack's own visibility listener.
 * Returns a cleanup that detaches the AppState listener.
 */
export function bindForegroundRefresh(
  manager: FocusManagerLike = focusManager,
  appState: AppStateSource = AppState,
) {
  manager.setEventListener(appStateFocusListener(appState));
  return () => manager.setEventListener(() => () => {});
}
