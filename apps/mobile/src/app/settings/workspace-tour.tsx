import { router, Stack } from "expo-router";
import { WorkspaceTourScreen } from "../../features/auth/workspace-tour-screen";
export default function Tour() {
  return (
    <>
      <Stack.Screen options={{ headerShown: false }} />
      <WorkspaceTourScreen
        onFinish={() => (router.canGoBack() ? router.back() : router.replace("/settings"))}
      />
    </>
  );
}
