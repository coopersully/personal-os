import { Redirect } from "expo-router";

/** The Agents page lists every connected app itself. */
export default function ConnectedAddress() {
  return <Redirect href="/settings/agents" />;
}
