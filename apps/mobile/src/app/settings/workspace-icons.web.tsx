import { Redirect } from "expo-router";

/** Only an iPhone has a Home Screen to add to, so this address opens Profile, as Look does. */
export default function BrowserAddress() {
  return <Redirect href="/settings?page=profile" />;
}
