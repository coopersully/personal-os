import {
  composeWorkspaceDecisions,
  readMailDecisions,
  workspaceDecisionKey,
} from "@personal-os/api-client/decisions";
import { useQuery } from "@tanstack/react-query";
import { useShownInterval } from "../../navigation/shown";
import type { useMail } from "../mail/data";
import { managedMailKey } from "../mail/data";

export const refId = workspaceDecisionKey;
export function useMailQueue(
  { api, owner }: Pick<ReturnType<typeof useMail>, "api" | "owner">,
  enabled = true,
  focusedReply = false,
) {
  const settings = {
    enabled: Boolean(owner),
    refetchInterval: useShownInterval(15_000),
    staleTime: 15_000,
    meta: { scopedReadFeedback: true },
  };
  const mail = useQuery({
    ...settings,
    enabled: !!owner && enabled,
    queryKey: ["decisions", owner, "mail"],
    queryFn: () => readMailDecisions(api),
  });
  const managed = useQuery({
    ...settings,
    enabled: !!owner && enabled,
    queryKey: managedMailKey(owner),
    refetchOnMount: focusedReply ? "always" : true,
    queryFn: () => api.getManagedMailState(),
  });
  const deferrals = useQuery({
    ...settings,
    queryKey: ["decisions", owner, "deferred"],
    queryFn: () => api.listDecisionDeferrals(),
  });
  const deferred = new Set(deferrals.data?.deferred.map(refId));
  const rows = !enabled
    ? []
    : composeWorkspaceDecisions({
        managed: managed.data?.decisions,
        rules: mail.data,
        deferred: deferrals.data?.deferred,
      });
  return { mail, managed, deferrals, deferred, rows };
}
