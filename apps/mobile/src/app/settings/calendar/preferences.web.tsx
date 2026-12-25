import { Redirect } from "expo-router";

/** The browser’s Calendar page holds every preference. */
export default function BrowserAddress() {
  return <Redirect href="/settings?page=calendar" />;
}
