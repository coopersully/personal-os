import { Redirect } from "expo-router";

/** The briefing is an iPhone notification; the browser sets up mornings with the other rituals. */
export default function BrowserAddress() {
  return <Redirect href="/settings?page=rituals" />;
}
