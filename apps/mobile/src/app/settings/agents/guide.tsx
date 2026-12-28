import { Redirect } from "expo-router";

/** Each app's page under Connect has the steps this one had. */
export default function GuideAddress() {
  return <Redirect href="/settings/agents/setup" />;
}
