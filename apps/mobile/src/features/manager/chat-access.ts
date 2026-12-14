import { router } from "expo-router";
import { Platform } from "react-native";
import { useSetupPoll } from "../auth/use-setup-poll";
import { useSettingsResource } from "../settings/data";

export function useMobileChatAccess(watch = false) {
  const native = Platform.OS !== "web";
  const status = useSettingsResource(
    "setup-chat",
    (api) => api.getTextingAgentStatus(),
    native,
    true,
  );
  const data = status.isError ? undefined : status.data;
  useSetupPoll(
    native && watch && !data?.chatReady && (!!data?.enabled || status.isError),
    status.refetch,
  );
  return {
    ready: !native || data?.chatReady === true,
    needsSetup: native && data?.chatReady === false,
    readiness: data?.readiness,
    hasRoutine: Boolean(data?.routines.length),
  };
}

export function openAgentSetup() {
  router.push({ pathname: "/guided-setup", params: { agent: "1" } });
}
