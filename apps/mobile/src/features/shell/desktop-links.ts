import { Linking } from "react-native";
import { isDesktopHost, openDesktopUrl } from "./desktop-host";

/**
 * Sends the Mac app's outside links to the system browser. Its webview cannot open windows, so
 * React Native Web's `Linking.openURL` (a `window.open`) does nothing there and still reports
 * success. Every caller keeps using `Linking`; a refused address now reaches its error toast.
 */
export function openLinksInSystemBrowser() {
  if (isDesktopHost()) Linking.openURL = openDesktopUrl;
}
