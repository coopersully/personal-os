import { Redirect } from "expo-router";

/** The browser’s Activity page is the full log. */
export default function BrowserAddress() {
  return <Redirect href="/settings?page=activity" />;
}
