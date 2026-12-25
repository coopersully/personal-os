import { useQueryClient } from "@tanstack/react-query";
import { router } from "expo-router";
import { useEffect, useRef, useState } from "react";
import { actionToast } from "../../components/action-toast";
import { ToggleRow } from "../../components/forms/form-rows";
import { RowTile, rowTone } from "../../components/forms/row-look";
import { useDirtyDismiss } from "../../components/forms/use-dirty-dismiss";
import type { IconName } from "../../components/icons";
import { useWorkspaceAccess } from "../../navigation/access";
import { useAuth } from "../auth/context";
import { confirmedRejection } from "../finances/mutations";
import { errorMessage } from "../tasks/data";
import { PageRow, PageTitle, RowGroup, SectionTitle } from "../tasks/page-parts";
import { confirm } from "../tasks/ui";
import { accessAreas } from "./access-row";
import { AppTile } from "./app-tile";
import { appPath } from "./connected-apps";
import { useSettingsAction, useSettingsRefresh, useSettingsResource } from "./data";
import { useConnectedApps } from "./overview-data";
import { LoadState, PageBar, PageButton, PageNote, PhonePage } from "./phone-page";

/** What an agent asks about first, unless the person lets it act alone. */
const asked: readonly { icon: IconName; title: string; detail?: string }[] = [
  { icon: "send", title: "Sending email", detail: "And turning on a mail rule" },
  {
    icon: "wallet",
    title: "Money approvals",
    detail: "Budgets, account changes and settings",
  },
  { icon: "refresh", title: "Connections", detail: "Syncing or disconnecting an account" },
  { icon: "settings", title: "Workspace and notification settings" },
];

export function AgentPolicyScreen() {
  const { state, session } = useAuth();
  return state.user ? <Policy key={`${state.user.id}:${session.epoch()}`} /> : null;
}

/** Whether agents wait for the person before the things nohmi asks about, and what those are. */
function Policy() {
  const connected = useConnectedApps();
  const access = useWorkspaceAccess();
  const action = useSettingsAction();
  const client = useQueryClient();
  const policy = useSettingsResource(
    "agent-execution-policy",
    (api) => api.getExecutionPolicySettings(),
    true,
    true,
  );
  const { state, session } = useAuth();
  const policyKey = ["settings", state.user?.id, session.epoch(), "agent-execution-policy"];
  // An explicit refresh reports its own failure through its toast; this marks that failure
  // as owned as soon as the read settles, before the screen renders it.
  const ownedError = useRef(0);
  const policyRefresh = useSettingsRefresh(
    [policyKey],
    [
      async () => {
        const result = await policy.refetch();
        if (result.error) ownedError.current = result.errorUpdatedAt;
        return result;
      },
    ],
    "Checked what is saved",
    "action",
  );
  // Every other failed read (the first one, or a later background one over cached data) is
  // reported here once, because this query opts out of the global read feedback.
  const reportedError = useRef(0);
  useEffect(() => {
    if (!policy.error) return;
    const failedAt = policy.errorUpdatedAt ?? 0;
    if (failedAt === ownedError.current || failedAt === reportedError.current) return;
    reportedError.current = failedAt;
    actionToast(errorMessage(policy.error)).error();
  }, [policy.error, policy.errorUpdatedAt]);
  // A save whose outcome is unknown (timeout, lost connection, server fault) keeps the
  // attempted value on screen and blocks further changes until an explicit refresh shows what
  // the server holds. The marker lives in the cache beside the policy, so leaving and
  // reopening the screen cannot present the cached value as the saved one.
  const unconfirmedKey = [...policyKey, "unconfirmed"];
  const [unconfirmed, setUnconfirmed] = useState<boolean | null>(
    () => client.getQueryData<boolean>(unconfirmedKey) ?? null,
  );
  const markUnconfirmed = async (attempted: boolean) => {
    client.setQueryDefaults(unconfirmedKey, { gcTime: Number.POSITIVE_INFINITY });
    client.setQueryData(unconfirmedKey, attempted);
    setUnconfirmed(attempted);
    await client.invalidateQueries({ queryKey: policyKey, exact: true, refetchType: "none" });
  };
  const refreshPolicy = async () => {
    const result = await policyRefresh.refresh();
    if (!result?.ok) return;
    client.removeQueries({ queryKey: unconfirmedKey, exact: true });
    setUnconfirmed(null);
  };
  const save = async (expectedVersion: number, reviewBypassEnabled: boolean) => {
    let attempted = false;
    let failure: unknown;
    const result = await action.run(
      async (api) => {
        attempted = true;
        try {
          const saved = await api.updateExecutionPolicySettings({
            expectedVersion,
            reviewBypassEnabled,
          });
          // The accepted policy is the server's answer. A read that started before the save
          // must not land after it and restore the old value and version.
          await client.cancelQueries({ queryKey: policyKey, exact: true });
          client.setQueryData(policyKey, saved);
        } catch (error) {
          failure = error;
          throw error;
        }
      },
      reviewBypassEnabled ? "They act without asking now" : "They ask you first now",
      "Saving…",
    );
    // Not sent at all (another action was running, or the session changed): nothing to recover.
    if (result?.ok || !attempted) return;
    if (!confirmedRejection(failure)) return markUnconfirmed(reviewBypassEnabled);
    // A definite rejection wrote nothing, so the switch stays on the saved policy. A conflict
    // means that policy is out of date, so read it again.
    if (failure.status === 409) await policy.refetch();
  };
  useDirtyDismiss(false, action.pending);
  const busy = action.pending || policyRefresh.pending || policy.isFetching;
  const shown = unconfirmed ?? policy.data?.reviewBypassEnabled;
  // Skipping the question also takes a permission of its own, which few apps hold.
  const able = (connected.data ?? []).filter((app) => app.live && app.actsAlone.length > 0);
  return (
    <PhonePage
      refreshScope={["settings"]}
      footer={
        unconfirmed !== null && (
          <PageButton
            primary
            label="Check what is saved"
            disabled={action.pending || policyRefresh.pending}
            onPress={() => void refreshPolicy()}
          />
        )
      }
    >
      <PageBar title="When they ask you" />
      {!policy.data ? (
        <LoadState query={policy} label="Loading" />
      ) : (
        <>
          <PageTitle
            title={
              shown ? "Some agents act without asking" : "Agents ask you before the big things"
            }
          />
          <RowGroup>
            <ToggleRow
              label="Ask me first"
              detail={
                unconfirmed === null
                  ? undefined
                  : "The connection dropped, so this may not be saved."
              }
              value={!shown}
              disabled={busy || unconfirmed !== null}
              onChange={(ask) => {
                const current = policy.data;
                if (!current) return;
                confirm(
                  ask ? "Ask you first again?" : "Let them act without asking?",
                  ask
                    ? "What needs your yes waits for you from now on."
                    : "Apps allowed to act alone will send email, approve money changes and disconnect accounts without waiting for you. Questions still come to you.",
                  () => save(current.version, !ask),
                );
              }}
            />
          </RowGroup>
          <SectionTitle title={shown ? "What they no longer ask about" : "What they ask about"} />
          <RowGroup>
            {asked
              .filter(({ icon }) => access.full || icon === "wallet" || icon === "refresh")
              .map(({ icon, title, detail }) => (
                <PageRow
                  key={title}
                  leading={<RowTile icon={icon} color={rowTone.gray} />}
                  title={title}
                  detail={detail}
                />
              ))}
          </RowGroup>
          {able.length > 0 && (
            <>
              <SectionTitle title={shown ? "Who this covers" : "Who could act alone"} />
              <RowGroup>
                {able.map((app) => (
                  <PageRow
                    key={app.id}
                    leading={<AppTile app={app} size={36} />}
                    title={app.name}
                    detail={new Intl.ListFormat("en-US").format(
                      app.actsAlone.map((area) => accessAreas[area].label),
                    )}
                    onPress={() => router.push(appPath(app.id))}
                  />
                ))}
              </RowGroup>
            </>
          )}
          {shown && !able.length && connected.data && (
            <PageNote text="None of your apps has permission to act alone, so they all still ask." />
          )}
        </>
      )}
    </PhonePage>
  );
}
