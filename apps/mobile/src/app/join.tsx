import { Redirect, useLocalSearchParams } from "expo-router";

/** A shared invite link opened on the web; the app takes the same path through its link opener. */
export default function JoinPage() {
  const { invite } = useLocalSearchParams<{ invite?: string }>();
  return <Redirect href={{ pathname: "/project-invite", params: { token: invite ?? "" } }} />;
}
