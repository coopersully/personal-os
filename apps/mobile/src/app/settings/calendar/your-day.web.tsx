import { Redirect } from "expo-router";

/** The browser keeps the hours of a normal day in Profile. */
export default function BrowserAddress() {
  return <Redirect href="/settings?page=profile" />;
}
