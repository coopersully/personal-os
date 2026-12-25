import { Redirect } from "expo-router";

/** Account is one page of the iPhone’s Settings; the browser lists each setting beside Profile. */
export default function BrowserAddress() {
  return <Redirect href="/settings?page=profile" />;
}
