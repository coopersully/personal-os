import { Redirect } from "expo-router";

/** The browser has its own switcher and search in the page header, so this address opens Today. */
export default function BrowserAddress() {
  return <Redirect href="/" />;
}
