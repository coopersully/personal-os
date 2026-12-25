import { Linking } from "react-native";

/** Opens a page of the provider's own, such as a file or its trash. */
export async function openProvider(url: string) {
  if (new URL(url).protocol !== "https:") throw new Error("That address can’t be opened.");
  await Linking.openURL(url);
}
