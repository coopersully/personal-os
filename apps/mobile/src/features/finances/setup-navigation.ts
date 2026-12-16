import { router } from "expo-router";

export function leaveFinanceSetup() {
  if (router.canGoBack()) router.back();
  else router.replace("/finances");
}
