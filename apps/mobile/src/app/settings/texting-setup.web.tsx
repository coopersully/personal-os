import { Redirect } from "expo-router";

/** The browser’s Texting page is the phone and consent setup. */
export default function BrowserAddress() {
  return <Redirect href="/settings?page=texting" />;
}
