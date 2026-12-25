import { Redirect } from "expo-router";

/** The browser has no page for one agent’s steps, so this address opens Agents. */
export default function BrowserAddress() {
  return <Redirect href="/settings?page=connections&subpage=agent-settings" />;
}
