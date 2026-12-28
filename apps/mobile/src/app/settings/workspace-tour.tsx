import { router, Stack } from "expo-router";
import { Tour as TourPages } from "../../features/auth/tour";
export default function Tour() {
  return (
    <>
      <Stack.Screen options={{ headerShown: false }} />
      <TourPages
        onFinish={() => (router.canGoBack() ? router.back() : router.replace("/settings"))}
      />
    </>
  );
}
