import { actionToast } from "../../components/action-toast";
import { isDesktopHost, openDesktopUrl } from "../shell/desktop-host";
import { appleAccountUrl, type ReturnTo } from "./provider-pages";

/** Google sends this tab back to setup. On a Mac the system browser asks, and nohmi finishes. */
export async function openGoogle(authorize: (returnTo: ReturnTo) => Promise<string>) {
  const url = await authorize("/setup");
  const { protocol, username, password } = new URL(url);
  if (protocol !== "https:" || username || password)
    throw new Error("The authorization address is invalid.");
  if (isDesktopHost()) return openDesktopUrl(url);
  window.location.assign(url);
}

export function openAppleAccount() {
  if (!isDesktopHost()) return void window.open(appleAccountUrl, "_blank", "noopener");
  openDesktopUrl(appleAccountUrl).catch(() =>
    actionToast("Couldn’t open Apple’s page").error("Try again in a moment."),
  );
}
