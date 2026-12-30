import { Linking, Platform } from "react-native";
import { isDesktopHost } from "../shell/desktop-host";

/** Opens a page outside nohmi, such as a provider's sign-in or a file of the person's there. */
export async function openOutside(url: string) {
  checkAddress(url);
  await Linking.openURL(url);
}

/**
 * Opens a provider's sign-in. A browser uses this tab, because it blocks a window that opens after a
 * request; the provider sends the tab back here. The apps open the browser and stay where they are.
 */
export async function openSignIn(url: string) {
  checkAddress(url);
  if (Platform.OS === "web" && !isDesktopHost()) window.location.assign(url);
  else await Linking.openURL(url);
}

function checkAddress(url: string) {
  const parsed = new URL(url);
  if (parsed.protocol !== "https:" || parsed.username || parsed.password)
    throw new Error("That address can’t be opened.");
}
