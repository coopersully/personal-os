import { Linking } from "react-native";
import { actionToast } from "../../components/action-toast";
import { appleAccountUrl, type ReturnTo } from "./provider-pages";

/** Google is approved in the browser, which then opens nohmi to finish. */
export async function openGoogle(authorize: (returnTo: ReturnTo) => Promise<string>) {
  const url = await authorize("/settings?section=connections");
  if (new URL(url).protocol !== "https:") throw new Error("The authorization address is invalid.");
  await Linking.openURL(url);
}

export function openAppleAccount() {
  void Linking.openURL(appleAccountUrl).catch(() =>
    actionToast("Couldn’t open Apple’s page").error("Try again in a moment."),
  );
}
