import { Redirect } from "expo-router";
import { Platform } from "react-native";
import { useAuth } from "../../features/auth/context";
import Today from "../../features/briefing/today";

export default function Home() {
  const { state } = useAuth();
  const status = state.user?.setup.status;
  if (Platform.OS !== "web" && (status === "not_started" || status === "in_progress"))
    return <Redirect href="/guided-setup" />;
  return <Today />;
}
