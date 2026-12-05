import { readMailDecisions } from "@personal-os/api-client/decisions";
import type { WorkspaceDecisionRef } from "@personal-os/domain";
import { useQuery } from "@tanstack/react-query";
import type { useMail } from "../mail/data";
import { managedMailKey } from "../mail/data";

export function refId(card: WorkspaceDecisionRef) {
  if ("managed" in card) return `mail-decision:${card.id}@${card.revision}`;
  return [card.workspace, card.id, card.revision].join(":");
}
export function useMailQueue(
  { api, owner }: Pick<ReturnType<typeof useMail>, "api" | "owner">,
  enabled = true,
) {
  const settings = {
    enabled: Boolean(owner),
    refetchInterval: 15_000,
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
    queryFn: () => api.getManagedMailState(),
  });
  const deferrals = useQuery({
    ...settings,
    queryKey: ["decisions", owner, "deferred"],
    queryFn: () => api.listDecisionDeferrals(),
  });
  const deferred = new Set(deferrals.data?.deferred.map(refId));
  const rows = [
    ...(!enabled ? [] : (managed.data?.decisions.filter((d) => d.state === "open") ?? [])).map(
      (managed) => ({
        workspace: "mail" as const,
        id: managed.threadId,
        revision: String(managed.version),
        managed,
      }),
    ),
    ...(!enabled ? [] : (mail.data ?? [])).map((rule) => ({
      workspace: "mail" as const,
      id: rule.id,
      revision: String(rule.version),
      rule,
    })),
  ].filter((card) => !deferred.has(refId(card)));
  return { mail, managed, deferrals, deferred, rows };
}
