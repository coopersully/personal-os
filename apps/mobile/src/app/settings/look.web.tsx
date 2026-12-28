import { Redirect } from "expo-router";

/** The browser has no page for the look, which follows the system, so this address opens Profile. */
export default function BrowserAddress() {
  return <Redirect href="/settings?page=profile" />;
}
