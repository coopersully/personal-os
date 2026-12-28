import { Linking } from "react-native";

/** Opens a page outside nohmi, such as a provider's sign-in or a file of the person's there. */
export async function openOutside(url: string) {
  const parsed = new URL(url);
  if (parsed.protocol !== "https:" || parsed.username || parsed.password)
    throw new Error("That address can’t be opened.");
  await Linking.openURL(url);
}
