import { Redirect } from "expo-router";

/** The browser’s Setup page is this guide. */
export default function BrowserAddress() {
  return <Redirect href="/settings/agents/setup" />;
}
