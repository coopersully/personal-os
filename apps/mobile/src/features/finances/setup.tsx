import { useQueryClient } from "@tanstack/react-query";
import { router, Stack, useLocalSearchParams } from "expo-router";
import { useEffect, useRef, useState } from "react";
import { actionToast, dismissToast } from "../../components/action-toast";
import { editorDismissOptions } from "../../components/editor-header";
import { Action, Actions } from "../../components/forms/form-rows";
import { useCurrentSession } from "./current-session";
import { useFinance, useFinanceRead } from "./data";
import { confirmedRejection, rejectionReason } from "./mutations";
import { FinanceSetupFlow } from "./setup-flow";
import { SetupMaintenance } from "./setup-maintenance";
import { leaveFinanceSetup } from "./setup-navigation";
import { Card, Copy, FinanceRow, FinanceScreen, ReadState, Section } from "./ui";

/** The server's onboarding snapshot. Only its `completedAt` says setup is complete. */
export function useFinanceOnboarding() {
  return useFinanceRead(["onboarding"], (api) => api.getFinanceOnboarding());
}

/** Owners whose setup already opened on its own in this app session. */
const openedThisSession = new Set<string>();

/**
 * Overview's way into setup. It appears only when a server read says setup is unfinished; a
 * pending or failed read claims nothing. The first time Finances opens with a bank linked and
 * setup unfinished, setup opens on its own, once per app session; it stays skippable.
 */
export function FinishFinanceSetup() {
  const { owner } = useFinance();
  const onboarding = useFinanceOnboarding();
  const data = onboarding.data;
  const ready =
    !!owner &&
    !!data &&
    data.completedAt === null &&
    !data.existingAccess &&
    (data.source.state === "usable" ||
      data.source.state === "syncing" ||
      data.source.state === "ownership_required");
  useEffect(() => {
    if (!ready || !owner || openedThisSession.has(owner)) return;
    openedThisSession.add(owner);
    router.push("/finance-setup");
  }, [owner, ready]);
  if (!data || data.completedAt !== null) return null;
  return (
    <Card rows>
      <FinanceRow
        title="Finish Finance setup"
        subtitle="Check what nohmi found in your bank"
        icon="settings"
        onPress={() => router.push("/finance-setup")}
      />
    </Card>
  );
}

/** Test seam: forget which owners already saw setup open on its own. */
export function resetFinanceSetupAutoOpen() {
  openedThisSession.clear();
}

/** Prepares a draft budget from the recorded profile, or opens the plan that already exists. */
function SetupBudget() {
  const { api, owner } = useFinance();
  const client = useQueryClient();
  const current = useCurrentSession();
  const budget = useFinanceRead(["budget"], (api) => api.getFinanceBudget());
  const [pending, setPending] = useState(false);
  const busy = useRef(false);
  async function prepare() {
    if (busy.current) return;
    busy.current = true;
    setPending(true);
    const id = actionToast("Preparing budget…").loading();
    try {
      const result = await api.setupFinances({ operation: "prepare_budget" });
      if (!current()) return void dismissToast(id);
      if (result.outcome === "completed") actionToast("Budget draft prepared").success({ id });
      else if (result.outcome === "failed")
        actionToast(result.communication.headline).error({ id });
      else actionToast(result.communication.headline).info({ id });
    } catch (error) {
      if (!current()) return void dismissToast(id);
      actionToast(
        confirmedRejection(error)
          ? `Budget not prepared.${rejectionReason(error)}`
          : "Couldn’t confirm the budget was prepared. Check Plan before trying again.",
      ).error({ id });
    } finally {
      busy.current = false;
      if (current()) setPending(false);
      // Whether a plan exists now is read again whatever the outcome was.
      void client.invalidateQueries({ queryKey: ["finances", owner] });
    }
  }
  return (
    <Section title="Budget">
      <ReadState query={budget}>
        {budget.data?.data ? (
          <Card rows>
            <FinanceRow
              title="Open budget"
              subtitle="Changes to your profile do not approve or activate a revised budget."
              icon="wallet"
              onPress={() => router.navigate("/finances/plan")}
            />
          </Card>
        ) : (
          <Card>
            <Copy secondary>
              Prepare a draft from the information you have recorded. Unknown amounts remain
              unknown. Approval and financial evidence are checked separately.
            </Copy>
            <Actions inset={false}>
              <Action label="Prepare budget" disabled={pending} onPress={() => void prepare()} />
            </Actions>
          </Card>
        )}
      </ReadState>
    </Section>
  );
}

/**
 * Finance setup on iPhone. Unfinished setup is the guided flow; finished setup keeps its budget
 * and record maintenance. The choice is made once per visit, so finishing the flow shows its
 * completion screen instead of switching views underneath it.
 */
export function FinanceSetupScreen() {
  const { review } = useLocalSearchParams<{ review?: string }>();
  const { owner } = useFinance();
  useEffect(() => {
    if (owner) openedThisSession.add(owner);
  }, [owner]);
  const onboarding = useFinanceOnboarding();
  const [mode, setMode] = useState<"flow" | "manage" | null>(null);
  const resolved =
    mode ?? (onboarding.data ? (onboarding.data.completedAt ? "manage" : "flow") : null);
  useEffect(() => {
    if (mode === null && resolved !== null) setMode(resolved);
  }, [mode, resolved]);
  if (review === "pay") return <FinanceSetupFlow key="pay" payOnly />;
  if (resolved === "flow") return <FinanceSetupFlow />;
  const header = (
    <Stack.Screen
      options={{
        title: "",
        ...editorDismissOptions({ label: "Close", onPress: leaveFinanceSetup }),
      }}
    />
  );
  if (resolved === null)
    return (
      <FinanceScreen title="Finance setup">
        {header}
        <ReadState query={onboarding}>{null}</ReadState>
      </FinanceScreen>
    );
  return (
    <FinanceScreen title="Finance setup">
      {header}
      <Copy secondary>Setup is finished. Your budget and record upkeep live here.</Copy>
      <Action
        label="Review pay"
        onPress={() => router.push({ pathname: "/finance-setup", params: { review: "pay" } })}
      />
      <SetupBudget />
      <SetupMaintenance />
    </FinanceScreen>
  );
}
