import { ApiClientError, isConflict } from "@personal-os/api-client";
import {
  type ConfirmFinanceSetupDraftInput,
  type FinanceBudgetVersion,
  type FinanceProfile,
  type FinanceProfileVersion,
  type FinanceSetupBill,
  type FinanceSetupBudgetIntent,
  type FinanceSetupDraft,
  type FinanceSetupPay,
  financeSetupBudgetStart,
  isLocalDate,
  setupBudgetResources,
  setupGoalReview,
  setupPaySources,
  splitPayComponents,
  unresolvedCurrentPay,
} from "@personal-os/domain";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { randomUUID } from "expo-crypto";
import { router } from "expo-router";
import { useEffect, useRef, useState } from "react";
import { ActivityIndicator, AppState, Pressable, Text, TextInput, View } from "react-native";
import { actionToast, dismissToast } from "../../components/action-toast";
import { Chevron } from "../../components/chevron";
import { Icon } from "../../components/icons";
import { RowPressable } from "../../components/row-pressable";
import { relativeTime } from "../../components/when";
import { useWorkspaceAccess } from "../../navigation/access";
import { inOwnApp } from "../../navigation/app-words";
import { spacing, useTheme } from "../../theme";
import { useFinancePush } from "../notifications/finance-push-provider";
import { Field } from "../tasks/ui";
import { accountStructure, accountsInOrder } from "./account-kind";
import { amountCents, monthName, writeFailure } from "./budget-write";
import { cashflowPage } from "./cashflow-data";
import { useCurrentSession } from "./current-session";
import { useFinance, useFinanceRead } from "./data";
import { confirmedRejection, rejectionReason } from "./mutations";
import { formatLocalDate, formatMoney } from "./presentation";
import { type AboutKnown, AboutYouStep, aboutAsks, GoalsStep, KeepInMindStep } from "./setup-about";
import { AccountStep, AccountsFoundStep, ConnectAccountsStep } from "./setup-accounts";
import { AddBillStep } from "./setup-add-bill";
import {
  BudgetGroups,
  BudgetRulesStep,
  budgetAllocations,
  budgetLines,
  ClaudeBudgetStep,
  ContinueWithClaude,
  DoesStep,
  goalExclusions,
  planNumbers,
  TrackStep,
  versionLines,
} from "./setup-budget";
import {
  beginSetupBudgetIntent,
  finishSetupBudgetIntent,
  readSetupBudgetIntent,
} from "./setup-budget-intent";
import { FinanceSetupFinished, type FinishedSummary, setupVerdictLine } from "./setup-finished";
import { MailAccountsStep } from "./setup-mail-accounts";
import { leaveFinanceSetup as leave } from "./setup-navigation";
import {
  invalidCorrection,
  type PayDecision,
  reviewedTakeHome,
  SetupPayReview,
  SetupPaySummary,
  setupAmount,
  setupPayCadence,
} from "./setup-pay";
import {
  Chips,
  Choice,
  card,
  financeSetupInk,
  financeSetupPrimary,
  financeSetupTint,
  Hint,
  Lead,
  Line,
  Page,
  type PageProps,
  Question,
  Stack,
  TextButton,
} from "./setup-pieces";

import { SetupReview } from "./setup-review";

export { budgetLines, goalMonthlyCents, planNumbers } from "./setup-budget";
export { financeSetupAccent, financeSetupPrimary } from "./setup-pieces";

type Step =
  | "connect"
  | "found"
  | `account:${string}`
  | "mail"
  | "about"
  | "goals"
  | "keep"
  | "draft"
  | "pay"
  | "bills"
  | "moves"
  | "rules"
  | "plan"
  | "track"
  | "does"
  | "notify";
type Decision = PayDecision;
type Decisions = Record<string, Decision>;
type BillEdits = Record<string, { revision: number; decision: Decision }>;
const billPageSize = 50;

/** Only include complete, visible edits in the wire format. */
function corrected(decision: Decision) {
  const { amountText, ...fields } = decision;
  const cents = amountText !== undefined ? setupAmount(amountText) : null;
  return { ...fields, ...(cents !== null ? { amountCents: cents } : {}) };
}

/** One line for money moves left out of spending, or nothing when none were found. */
function notSpendingLine(moves: FinanceSetupDraft["notSpending"]) {
  const count = moves.transferCount + moves.cardPaymentCount + moves.refundCount;
  if (!count) return null;
  return `${count} ${count === 1 ? "move" : "moves"} between accounts, card payments or refunds left out of spending`;
}

const cadenceCopy: Record<string, string> = {
  weekly: "every week",
  biweekly: "every 2 weeks",
  semimonthly: "twice a month",
  monthly: "every month",
  quarterly: "every 3 months",
  yearly: "every year",
  irregular: "on no fixed schedule",
};

const money = (cents: number | null, currency: string | null) =>
  cents === null ? "Can’t tell yet" : formatMoney(cents / 100, currency);

/**
 * Guided Finances setup: nohmi shows what it found in synced accounts and the person confirms it.
 * Every ask is yes/no with nohmi's answer filled in; a fix edits a found value, never a blank one.
 */
export function FinanceSetupFlow({ payOnly = false }: { payOnly?: boolean } = {}) {
  const { api, owner } = useFinance();
  const access = useWorkspaceAccess();
  const client = useQueryClient();
  const current = useCurrentSession();
  const push = useFinancePush();
  const [resolvedAttempt, setResolvedAttempt] = useState<string | null>(null);
  const [staleVersion, setStaleVersion] = useState<string | null>(null);
  // Read once on entry, before any setup edits. Ordinary Finance cache
  // invalidations must not interrupt an approval that is still being sent.
  const recovery = useQuery({
    queryKey: ["setup-budget-recovery", owner],
    enabled: !!owner && !payOnly,
    retry: false,
    gcTime: 0,
    refetchOnWindowFocus: false,
    refetchOnReconnect: false,
    refetchOnMount: "always",
    queryFn: async () => {
      if (!owner) return null;
      const intent = await readSetupBudgetIntent(owner);
      if (!intent) return null;
      const result = await api.recoverFinanceSetupBudget(intent);
      if (result.state === "missing") {
        await finishSetupBudgetIntent(owner, intent);
        return null;
      }
      return { intent, result };
    },
  });
  const draftQuery = useFinanceRead(["setup-draft"], async (api) => {
    try {
      return await api.getFinanceSetupDraft();
    } catch (error) {
      if (error instanceof ApiClientError && error.status === 404 && error.code === "not_found") {
        return null;
      }
      throw error;
    }
  });
  const onboarding = useFinanceRead(["onboarding"], (api) => api.getFinanceOnboarding());
  const accounts = useFinanceRead(["accounts"], (api) => api.listFinanceAccounts());
  const budget = useFinanceRead(["budget"], (api) => api.getFinanceBudget());
  const categories = useFinanceRead(["categories"], (api) => api.getFinanceCategories());
  const profile = useFinanceRead(["financial-profile"], (api) => api.getFinancialProfile());
  const payroll = useFinanceRead(["payroll-profile"], (api) => api.getFinanceProfile());
  const goals = useFinanceRead(["goals"], (api) => api.listFinanceGoals());
  // Only whether Mail is connected; the page itself searches Mail when it opens.
  const mail = useFinanceRead(
    ["setup-mail-accounts"],
    (api) => api.getFinanceMailAccounts(),
    !!draftQuery.data && access.includes("mail"),
  );
  const [step, setStep] = useState<Step | null>(payOnly ? "pay" : null);
  /**
   * The accounts this visit walks through, fixed once they first load so confirming one doesn't
   * pull it out from under the person. Accounts linked later in the visit are added at the end.
   */
  const [walk, setWalk] = useState<string[]>([]);
  const synced = (accounts.data?.accounts ?? []).filter((account) => account.provider === "plaid");
  // Same order as the found list: each account, then the vaults inside it.
  const unwalked = accountsInOrder(synced, accountStructure(synced))
    .map((row) => row.account)
    .filter((account) => !walk.includes(account.id));
  const toWalk = unwalked.filter(
    (account) => !account.confirmedRole || account.ownershipType === "unknown",
  );
  useEffect(() => {
    if (toWalk.length) setWalk((before) => [...before, ...toWalk.map((account) => account.id)]);
  }, [toWalk.map, toWalk.length]);
  /**
   * The About you, goals and keep-in-mind asks this visit shows, fixed once what nohmi knows has
   * loaded so answering one doesn't remove it from the steps. A failed read skips that ask.
   */
  const [asks, setAsks] = useState<ReturnType<typeof aboutAsks> | null>(null);
  const settled = [profile, payroll, goals].every((query) => query.isSuccess || query.isError);
  // Versions this visit saved, until a refetch catches up with them.
  const [savedProfile, setSavedProfile] = useState<FinanceProfileVersion | null>(null);
  const [savedPayroll, setSavedPayroll] = useState<FinanceProfile | null>(null);
  const readProfile = profile.data?.outcome === "completed" ? (profile.data.data ?? null) : null;
  const readPayroll = payroll.data ?? null;
  const known: AboutKnown = {
    profile:
      savedProfile && savedProfile.version > (readProfile?.version ?? 0)
        ? savedProfile
        : readProfile,
    payroll:
      savedPayroll && savedPayroll.updatedAt > (readPayroll?.updatedAt ?? "")
        ? savedPayroll
        : readPayroll,
    goals: goals.data?.outcome === "completed" ? goals.data.data : [],
    remember: (saved) => {
      if (saved.profile) setSavedProfile(saved.profile);
      if (saved.payroll) setSavedPayroll(saved.payroll);
    },
  };
  if (!asks && settled) {
    const wanted = aboutAsks(known);
    setAsks({
      about: wanted.about && profile.isSuccess && payroll.isSuccess,
      goals: wanted.goals && goals.isSuccess,
      keep: wanted.keep && profile.isSuccess,
    });
  }
  const [pay, setPay] = useState<Decisions>({});
  const [billLimit, setBillLimit] = useState(billPageSize);
  const [bills, setBills] = useState<BillEdits>({});
  // Adding or undoing a bill returns a new snapshot. Keep independent corrections
  // only for the revisions the person saw, including edits on later pages.
  const billChanged = (row: FinanceSetupBill) =>
    bills[row.id] !== undefined && bills[row.id].revision !== row.revision;
  const billDecision = (row: FinanceSetupBill): Decision =>
    (!billChanged(row) && bills[row.id]?.decision) || { keep: true };
  const billNeedsReview = (row: FinanceSetupBill) =>
    billChanged(row) || invalidCorrection(bills[row.id]?.decision);
  const [addingBill, setAddingBill] = useState(false);
  const [flexibleText, setFlexibleText] = useState<string>();
  /** The month the budget starts; unset means setup's suggestion. */
  const [selectedPayday, choosePayday] = useState<string | null>(null);
  const [confirmedOmission, setConfirmedOmission] = useState<string | null>(null);
  const [reviewedGoals, setReviewedGoals] = useState<string | null>(null);
  const [startChoice, setStartChoice] = useState<string | null>(null);
  const [confirmed, setConfirmed] = useState<FinanceSetupDraft | null>(null);
  const [approved, setApproved] = useState(false);
  /** Whether to go on with a budget the person made with Claude, or set it aside for nohmi's. */
  const [claude, setClaude] = useState<"continue" | "start_over" | null>(null);
  // Coming back from Claude: look for the budget it proposed.
  const refetchBudget = budget.refetch;
  useEffect(() => {
    const listener = AppState.addEventListener("change", (next) => {
      if (next === "active") void refetchBudget();
    });
    return () => listener.remove();
  }, [refetchBudget]);
  const [review, setReview] = useState(false);
  const [finished, setFinished] = useState<FinishedSummary | null>(null);
  const [pending, setPending] = useState(false);
  const busy = useRef(false);
  const keys = useRef(new Map<string, string>());
  // Keep edits on the exact snapshot the person reviewed. A background refetch
  // must never attach an old answer to a newer account or bill revision.
  const [editing, setEditing] = useState<FinanceSetupDraft | null>(null);
  const loadedDraft = editing ?? confirmed ?? draftQuery.data;
  // Older API releases can return a draft built from inferred or bulk-approved pay.
  const draft: typeof loadedDraft =
    loadedDraft && !loadedDraft.pay.some((row) => row.reviewed && row.status === "active")
      ? {
          ...loadedDraft,
          verdict:
            loadedDraft.verdict.state === "estimate"
              ? { state: "unknown", reason: "no_payday" }
              : loadedDraft.verdict,
          plan: { ...loadedDraft.plan, incomeMonthlyCents: null },
        }
      : loadedDraft?.verdict.state === "estimate" &&
          unresolvedCurrentPay(loadedDraft.pay, loadedDraft.asOf).length > 0
        ? { ...loadedDraft, verdict: { state: "unknown", reason: "unconfirmed_schedule" } }
        : loadedDraft;
  const [showPay, setShowPay] = useState(payOnly);

  if (finished) return <FinanceSetupFinished summary={finished} />;
  const checking =
    !!owner && !payOnly && (recovery.isFetching || recovery.isError || recovery.isPending);
  if (!checking && draftQuery.data === null && onboarding.data) {
    return <SetupReview key={owner} initial={onboarding.data} refetch={onboarding.refetch} />;
  }
  // Waits for the Mail check too, so its page doesn't appear ahead of one already shown.
  if (
    checking ||
    !draft ||
    !onboarding.data ||
    !accounts.data ||
    !asks ||
    (access.includes("mail") && mail.isPending)
  ) {
    const failed =
      draftQuery.isError ||
      onboarding.isError ||
      accounts.isError ||
      (checking && recovery.isError);
    return (
      <Page
        step={0}
        title="Finances"
        back={leave}
        backLabel="Later"
        secondary={leave}
        secondaryLabel="Finish later"
        next={() => {
          if (checking) void recovery.refetch();
          void draftQuery.refetch();
          void onboarding.refetch();
          void accounts.refetch();
        }}
        nextLabel="Try again"
        disabled={!failed}
      >
        {failed ? (
          <Lead>Setup couldn’t be loaded. Your bank data is safe; try again.</Lead>
        ) : (
          <ActivityIndicator accessibilityLabel="Loading what nohmi found" />
        )}
      </Page>
    );
  }

  const walked = walk.flatMap((id) => synced.find((account) => account.id === id) ?? []);
  const steps: Step[] = [
    // Nothing synced yet: connect first. The draft has nothing to show until a bank is linked.
    ...(!synced.length && draft.source === "none" ? (["connect"] as const) : []),
    ...(walked.length ? (["found"] as const) : []),
    ...walked.map((account) => `account:${account.id}` as const),
    // A failed read skips the page; setup never waits on Mail.
    ...(mail.data?.mailConnected ? (["mail"] as const) : []),
    ...(asks.about ? (["about"] as const) : []),
    ...(asks.goals ? (["goals"] as const) : []),
    ...(asks.keep ? (["keep"] as const) : []),
    ...(showPay || draft.pay.some((row) => !row.reviewed) ? (["pay"] as const) : []),
    "draft",
    // Shown with no bills found too, so a missed one can be added from a charge.
    ...(draft.bills.length || draft.source !== "none" ? (["bills"] as const) : []),
    ...(draft.notSpending.items.length ? (["moves"] as const) : []),
    "rules",
    "plan",
    "track",
    "does",
    ...(push && !push.enabled ? (["notify"] as const) : []),
  ];
  const active = step && steps.includes(step) ? step : (steps[0] as Step);
  const index = steps.indexOf(active);
  const go = (offset: number) => setStep(steps[index + offset] ?? active);
  const back = payOnly || index === 0 ? leave : () => go(-1);
  const backLabel = index === 0 ? "Later" : "Back";

  const keyFor = (slot: string) => {
    const key = keys.current.get(slot) ?? randomUUID();
    keys.current.set(slot, key);
    return key;
  };

  async function confirm(
    source: FinanceSetupDraft,
    payReview?: ConfirmFinanceSetupDraftInput["payReview"],
  ): Promise<FinanceSetupDraft | null> {
    if (!payReview && (source.bills.length > billLimit || source.bills.some(billNeedsReview))) {
      setStep("bills");
      return null;
    }
    const transition = payReview?.transition;
    const ending =
      transition && (transition.kind === "payroll_switch" || transition.kind === "job_change")
        ? splitPayComponents([...source.pay, ...(source.pastPay ?? [])], transition.previousId)
        : new Set<string>();
    const payRows = [
      ...source.pay,
      ...(source.pastPay ?? []).filter(
        (row) =>
          row.id === payReview?.unlinkId ||
          pay[row.id]?.keep ||
          row.id === transition?.previousId ||
          row.id === transition?.currentId,
      ),
    ];
    const input = {
      ...(source.reviewRevision ? { reviewRevision: source.reviewRevision } : {}),
      pay: payReview
        ? payRows.map((row) => {
            if (
              !pay[row.id] &&
              !row.reviewed &&
              !ending.has(row.id) &&
              row.id !== transition?.currentId &&
              row.id !== transition?.previousId &&
              row.id !== payReview.unlinkId
            )
              return { id: row.id, revision: row.revision, keep: null };
            const decision = pay[row.id] ?? {
              keep: row.status === "active" && row.reviewed === true,
            };
            const keep =
              row.id === transition?.currentId
                ? true
                : ending.has(row.id)
                  ? false
                  : row.id === transition?.previousId
                    ? transition.kind === "concurrent" || transition.kind === "split_deposit"
                    : decision.keep;
            return {
              id: row.id,
              revision: row.revision,
              ...(keep ? corrected({ ...decision, keep }) : { keep: false }),
            };
          })
        : [],
      ...(payReview ? { payReview } : {}),
      bills: payReview
        ? []
        : source.bills.map((row) => ({
            id: row.id,
            revision: row.revision,
            ...corrected(billDecision(row)),
          })),
    };
    const slot = `${owner}:confirm:${JSON.stringify(input)}`;
    const id = actionToast("Saving what you confirmed…").loading();
    try {
      const result = await api.confirmFinanceSetupDraft({
        ...input,
        idempotencyKey: keyFor(slot),
      });
      keys.current.delete(slot);
      if (!current()) {
        dismissToast(id);
        return null;
      }
      const draftKey = ["finances", owner, "setup-draft"];
      await client.cancelQueries({ queryKey: draftKey, exact: true });
      if (!current()) {
        dismissToast(id);
        return null;
      }
      setEditing(null);
      setConfirmed(payReview ? null : result.draft);
      setPay({});
      // A pay review does not submit any of the bill edits.
      if (!payReview) setBills({});
      setBillLimit(billPageSize);
      client.setQueryData(draftKey, result.draft);
      void client.invalidateQueries({ queryKey: ["today", owner, "glance"] });
      void client.invalidateQueries({
        queryKey: ["finances", owner],
        predicate: ({ queryKey }) => queryKey[2] !== "setup-draft",
      });
      actionToast("Saved what you confirmed").success({ id });
      return result.draft;
    } catch (error) {
      const rejected = confirmedRejection(error);
      if (rejected) keys.current.delete(slot);
      if (!current()) {
        dismissToast(id);
        return null;
      }
      if (rejected && error.status === 409) {
        setEditing(null);
        setConfirmed(null);
        setBillLimit(billPageSize);
        setPay({});
        setBills({});
        void draftQuery.refetch();
        actionToast(
          "Something changed since this was shown. Nothing was saved; check again.",
        ).error({
          id,
        });
        setStep(payReview ? "pay" : "draft");
      } else
        actionToast(
          rejected
            ? `Not saved.${rejectionReason(error)}`
            : "Couldn’t confirm this was saved. Try again; it won’t be saved twice.",
        ).error({ id });
      return null;
    }
  }

  async function run(action: () => Promise<unknown>) {
    if (busy.current) return;
    busy.current = true;
    setPending(true);
    try {
      await action();
    } finally {
      busy.current = false;
      if (current()) setPending(false);
    }
  }

  async function confirmAndGo(target: Step) {
    if (confirmed || (await confirm(draft as FinanceSetupDraft))) setStep(target);
  }
  /** The step after this one; the budget is always built from saved answers. */
  const forward = () =>
    steps[index + 1] === "rules" ? void run(() => confirmAndGo("rules")) : go(1);

  function showFinished() {
    const latest = draft as FinanceSetupDraft;
    setFinished({
      verdict: latest.verdict,
      currencyCode: latest.currencyCode,
      payCount: latest.pay.filter((row) => row.reviewed && row.status === "active").length,
      billCount: latest.bills.filter((row) => billDecision(row).keep).length,
      planApproved: approved,
    });
  }
  function finish() {
    if (onboarding.data?.completedAt) showFinished();
    else setReview(true);
  }
  if (review)
    return (
      <SetupReview
        key={owner}
        initial={onboarding.data}
        refetch={onboarding.refetch}
        onComplete={showFinished}
      />
    );

  /** Called only inside `run`, so it finishes directly instead of starting another run. */
  async function afterPlan() {
    if (steps.includes("notify")) setStep("notify");
    else finish();
  }

  const common = {
    step: index,
    back,
    backLabel,
    secondary: leave,
    secondaryLabel: "Finish later",
    disabled: pending,
  };

  if (owner && !payOnly && recovery.data && resolvedAttempt !== recovery.data.intent.approve) {
    const { intent, result } = recovery.data;
    const resolve = async () => {
      if (result.state !== "proposal") await finishSetupBudgetIntent(owner, intent);
      if (!current()) return;
      setResolvedAttempt(intent.approve);
      if (result.state === "changed") {
        reviewChangedBudget(result.versionId);
      } else {
        setApproved(true);
        void budget.refetch();
        setStep("does");
      }
    };
    return (
      <Page
        {...common}
        step={0}
        back={leave}
        backLabel="Later"
        title="Your budget"
        nextLabel={
          result.state === "proposal"
            ? "Approve budget"
            : result.state === "active"
              ? "Continue"
              : "Review setup"
        }
        next={() =>
          void run(async () => {
            if (
              result.state === "proposal" &&
              !(await approveVersion(
                result.budget,
                actionToast("Approving your budget…").loading(),
                intent,
              ))
            )
              return;
            await resolve();
          })
        }
      >
        {result.state === "proposal" ? (
          <>
            <Lead>{`Review your saved budget for ${monthName(result.budget.effectiveFrom)}`}</Lead>
            <Hint>
              A budget says how much goes to bills, everyday spending and goals each month. Check
              the amounts before approving. Your pay and bills are already saved.
            </Hint>
            <BudgetGroups {...versionLines(result.budget)} currency="USD" />
            {[...new Set(result.budget.assumptions)].map((note) => (
              <Hint key={note}>{note}</Hint>
            ))}
          </>
        ) : result.state === "active" ? (
          <Lead>{`Your budget for ${monthName(result.month)} is active.`}</Lead>
        ) : (
          <Lead>This budget changed. Review your setup before making a new plan.</Lead>
        )}
      </Page>
    );
  }
  if (active === "connect") return <ConnectAccountsStep common={common} />;

  if (active === "found")
    return <AccountsFoundStep common={common} accounts={synced} next={() => go(1)} />;

  if (active.startsWith("account:")) {
    const account = walked.find((row) => `account:${row.id}` === active);
    if (account)
      return (
        <AccountStep
          key={account.id}
          common={common}
          account={account}
          position={walked.indexOf(account) + 1}
          total={walked.length}
          accounts={synced}
          categories={categories.data ?? []}
          next={() => go(1)}
        />
      );
  }

  if (active === "mail") return <MailAccountsStep common={common} next={() => go(1)} />;

  const reading = { months: draft.history.months, syncing: draft.source === "syncing" };
  if (active === "about")
    return <AboutYouStep common={common} known={known} {...reading} next={() => go(1)} />;
  if (active === "goals")
    return (
      <GoalsStep common={common} known={known} accounts={synced} {...reading} next={() => go(1)} />
    );
  if (active === "keep")
    return <KeepInMindStep common={common} known={known} {...reading} next={() => go(1)} />;

  if (
    (active === "pay" && draft.pay.length > 1000) ||
    (active === "bills" && draft.bills.length > 1000) ||
    (active === "draft" && draft.bills.length > 1000)
  ) {
    return (
      <Page
        {...common}
        title="Review recurring payments"
        nextLabel="Open Cash Flow"
        next={() => cashflowPage("bills")}
      >
        <Lead>More than 1,000 payments need review.</Lead>
        <Hint>
          Review recurring payments in Cash Flow first. Return here to confirm the remaining sources
          together.
        </Hint>
      </Page>
    );
  }
  if (active === "draft")
    return (
      <Page
        {...common}
        title="Finances"
        secondaryLabel="Review later"
        next={() => {
          // All bills, including those after payday, must be inspectable before confirmation.
          // Keep the reviewed revision through the transfers page and any background refresh.
          setEditing(draft);
          forward();
        }}
        nextLabel={steps[index + 1] === "bills" ? "Review bills" : "Continue"}
      >
        <Lead>Here’s where you stand</Lead>
        <Hint>
          This is a first estimate of what you can spend before your next payday: the money in your
          spending accounts, less the bills due by then. Next, you check the bills behind it.
        </Hint>
        <SetupPaySummary
          gross={known.payroll?.grossAnnualIncome ?? null}
          monthlyCents={reviewedTakeHome(draft)}
          currency={draft.currencyCode}
        />
        <Verdict draft={draft} />
        <TextButton
          label="Review pay"
          onPress={() => {
            setShowPay(true);
            setStep("pay");
          }}
        />
      </Page>
    );

  function afterPay(reviewed: FinanceSetupDraft) {
    if (payOnly && !(reviewed.verdict.state === "estimate" && reviewed.verdict.billReviewRequired))
      leave();
    else setStep("draft");
  }

  if (active === "pay")
    return (
      <SetupPayReview
        key={owner}
        page={{
          ...common,
          secondary: payOnly
            ? leave
            : () => {
                setPay({});
                if (!Object.keys(bills).length) {
                  setEditing(null);
                  setBillLimit(billPageSize);
                }
                go(1);
              },
          secondaryLabel: "Review pay later",
        }}
        draft={draft}
        accounts={accounts.data.accounts}
        payroll={known.payroll}
        onSalarySaved={(value) => known.remember({ payroll: value })}
        decisions={pay}
        onDecision={(id, decision) => {
          setEditing(draft);
          setPay((prior) => ({ ...prior, [id]: decision }));
        }}
        confirm={(payReview) => {
          if (
            !payReview.unlinkId &&
            !payReview.transition &&
            !payReview.manual &&
            !Object.keys(pay).length
          ) {
            afterPay(draft);
          } else
            void run(async () => {
              const reviewed = await confirm(draft, payReview);
              if (reviewed) afterPay(reviewed);
            });
        }}
        renderPay={(row, required) => (
          <PayCard
            required={required}
            key={row.id}
            row={row}
            currency={row.currencyCode ?? draft.currencyCode}
            asOf={draft.asOf}
            decision={
              required
                ? { ...pay[row.id], keep: true }
                : (pay[row.id] ?? (row.reviewed ? { keep: row.status === "active" } : undefined))
            }
            change={(next) => {
              setEditing(draft);
              setPay((prior) => ({ ...prior, [row.id]: next }));
            }}
          />
        )}
      />
    );

  if (active === "bills") {
    const edited = draft.bills.some((row) => bills[row.id]);
    const nextCount = Math.min(billPageSize, draft.bills.length - billLimit);
    if (addingBill)
      return (
        <AddBillStep
          common={common}
          asOf={draft.asOf}
          synced={new Set(synced.map((account) => account.id))}
          categories={categories.data ?? []}
          added={(result) => {
            // A refetch still in flight from an earlier save must not overwrite the new draft.
            void client.cancelQueries({ queryKey: ["finances", owner, "setup-draft"] });
            client.setQueryData(["finances", owner, "setup-draft"], result.draft);
            // A confirmed draft is saved again with the new bill when setup moves on.
            setEditing(result.draft);
            setConfirmed(null);
            setBillLimit(billPageSize);
            setAddingBill(false);
          }}
          refresh={() => {
            if (!current()) return;
            // Undo can still be on screen after moving to the transfer review.
            // Reopen the list before the newer draft can be submitted.
            void run(async () => {
              setStep("bills");
              setBillLimit(billPageSize);
              setConfirmed(null);
              setPay({});
              // A failed refetch retains the pre-Undo cache. Reset this one read
              // so a failure shows the existing retry screen, never deleted rows.
              const queryKey = ["finances", owner, "setup-draft"];
              setEditing(null);
              await client.resetQueries({ queryKey, exact: true });
              if (current()) setEditing(client.getQueryData<FinanceSetupDraft>(queryKey) ?? null);
            });
          }}
          cancel={() => setAddingBill(false)}
        />
      );
    return (
      <Page
        {...common}
        title="Bills"
        disabled={common.disabled || draft.bills.slice(0, billLimit).some(billNeedsReview)}
        next={() => {
          setEditing(draft);
          if (draft.bills.length > billLimit) setBillLimit((n) => n + billPageSize);
          else if (payOnly)
            void run(async () => {
              if (await confirm(draft)) leave();
            });
          else forward();
        }}
        nextLabel={
          nextCount > 0
            ? nextCount === 1
              ? "Review next bill"
              : `Review next ${nextCount} bills`
            : edited || !draft.bills.length
              ? "Continue"
              : "All correct"
        }
      >
        {draft.bills.length ? (
          <>
            <Lead>
              {draft.bills.length === 1
                ? "Is this a bill you still pay?"
                : `Are these ${draft.bills.length} bills you still pay?`}
            </Lead>
            <BillMeaning />
            <Hint>
              Untick anything that isn’t a bill or that you’ve stopped paying. Tap a name to fix its
              amount or date.
            </Hint>
            <Stack>
              {draft.bills.slice(0, billLimit).map((row) => (
                <BillRow
                  key={`${row.id}:${row.revision}`}
                  row={row}
                  currency={row.currencyCode ?? draft.currencyCode}
                  changed={billChanged(row)}
                  decision={billDecision(row)}
                  change={(next) => {
                    setEditing(draft);
                    setConfirmed(null);
                    setBills((previous) => ({
                      ...previous,
                      [row.id]: { revision: row.revision, decision: next },
                    }));
                  }}
                />
              ))}
            </Stack>
          </>
        ) : (
          <>
            <Lead>No bills found yet.</Lead>
            <BillMeaning />
            <Hint>If you have one, add it from one of its charges.</Hint>
          </>
        )}
        <AddAnotherRow onPress={() => setAddingBill(true)} />
      </Page>
    );
  }

  if (active === "moves") {
    const counts = draft.notSpending;
    const parts = [
      counts.transferCount &&
        `${counts.transferCount} ${counts.transferCount === 1 ? "transfer" : "transfers"}`,
      counts.cardPaymentCount &&
        `${counts.cardPaymentCount} card ${counts.cardPaymentCount === 1 ? "payment" : "payments"}`,
      counts.refundCount &&
        `${counts.refundCount} ${counts.refundCount === 1 ? "refund" : "refunds"}`,
    ].filter(Boolean);
    return (
      <Page
        {...common}
        title="Not spending"
        next={() => void run(() => confirmAndGo(steps[index + 1] ?? "rules"))}
        nextLabel="Correct"
      >
        <Lead>{`nohmi won’t count ${parts.join(", ")} as spending. Correct?`}</Lead>
        <Hint>
          A transfer moves money between your own accounts. A card payment pays for things nohmi
          already counted when you bought them. A refund is money back. Check that nothing here is
          something you bought. You can fix one later from its page
          {inOwnApp("finances", "", " in Finances")}.
        </Hint>
        <Stack>
          {counts.items.map((item) => (
            <Line
              key={item.id}
              title={item.name}
              detail={`${item.kind === "transfer" ? "Transfer" : item.kind === "card_payment" ? "Card payment" : "Refund"} · ${formatLocalDate(item.date)}`}
              value={money(item.amountCents, draft.currencyCode)}
            />
          ))}
        </Stack>
      </Page>
    );
  }

  const start = financeSetupBudgetStart(draft.asOf);
  const month = startChoice ?? start.suggested;
  // A failed refetch may retain an older list. Never fund from that cached response.
  const goalRead =
    goals.isSuccess && goals.data?.outcome === "completed" && goals.data.data.length <= 500
      ? goals.data.data
      : null;
  const goalList = goalRead ?? [];
  const goalReview = setupGoalReview(goalRead, draft.asOf);
  const goalKey = JSON.stringify(goalReview);
  const needsOmission = goalReview.mode !== "reviewed";
  const goalsReady = !goals.isFetching && (!needsOmission || confirmedOmission === goalKey);
  const retryGoals = () =>
    void run(async () => {
      const id = actionToast("Checking goals…").loading();
      const fresh = await goals.refetch();
      if (!current()) return void dismissToast(id);
      if (fresh.isSuccess && fresh.data?.outcome === "completed" && fresh.data.data.length <= 500)
        actionToast("Goals refreshed.").success({ id });
      else actionToast("Couldn’t load goals.").error({ id });
    });
  const options = { start: month, notes: known.profile?.preferences.notes ?? [] };
  const flexibleCents =
    flexibleText === undefined ? draft.plan.flexibleMonthlyCents : amountCents(flexibleText);
  const numbers = planNumbers(draft, flexibleCents);
  const drafted = numbers ? budgetLines(draft, numbers, goalList, options) : null;
  const goalNotes = goalExclusions(goalRead, draft.asOf, drafted?.lines ?? []);
  const latestBudget = budget.data?.data;
  const saved =
    latestBudget?.id === staleVersion && latestBudget.status === "proposed"
      ? null
      : (latestBudget ?? null);
  // Only an agent's proposal for this setup month resumes here; an older or later month's
  // proposal is not the budget this setup is about. (Budget versions don't say which agent
  // proposed them, so any agent's proposal for the month qualifies.)
  const fromClaude =
    saved?.status === "proposed" &&
    saved.createdByActorType === "agent" &&
    saved.effectiveFrom === month &&
    onboarding.data.completedAt === null &&
    claude !== "start_over"
      ? saved
      : null;
  /** Confirms the draft if it isn't yet, then moves on without approving a budget. */
  const skipBudget = () =>
    run(async () => {
      if (confirmed || (await confirm(draft as FinanceSetupDraft))) setStep("does");
    });

  if (active === "rules") return <BudgetRulesStep common={common} next={() => go(1)} />;

  const chosen = claude === "continue" && fromClaude ? versionLines(fromClaude) : drafted;
  // Without lines to track (the plan changed underneath), show the plan instead.
  const changedGoals = claude !== "continue" && reviewedGoals !== goalKey;
  if (active === "plan" || (active === "track" && (!chosen || changedGoals))) {
    if (fromClaude)
      return (
        <ClaudeBudgetStep
          common={common}
          version={fromClaude}
          currency={draft.currencyCode}
          startOver={() => setClaude("start_over")}
          next={() => {
            setClaude("continue");
            setStep("track");
          }}
        />
      );
    return (
      <PlanStep
        goalsReady={goalsReady}
        goalNotes={goalNotes}
        omission={
          needsOmission
            ? {
                label:
                  goalReview.mode === "without_goals"
                    ? "Continue without funding goals"
                    : "Leave unverified goals unfunded",
                selected: confirmedOmission === goalKey,
                confirm: () => setConfirmedOmission(confirmedOmission === goalKey ? null : goalKey),
                retry: retryGoals,
              }
            : null
        }
        selectedPayday={selectedPayday}
        choosePayday={choosePayday}
        common={common}
        draft={draft}
        flexible={flexibleCents}
        flexibleText={flexibleText}
        setFlexibleText={setFlexibleText}
        lines={drafted}
        month={month}
        start={start}
        setMonth={setStartChoice}
        existing={
          saved && !(saved.status === "proposed" && saved.createdByActorType === "agent")
            ? saved.status
            : null
        }
        next={() => {
          setClaude(null);
          setReviewedGoals(goalKey);
          setStep("track");
        }}
        skip={() => void skipBudget()}
      />
    );
  }

  if (active === "track" && chosen) {
    return (
      <TrackStep
        common={{ ...common, disabled: common.disabled || (claude !== "continue" && !goalsReady) }}
        goalNotes={claude === "continue" ? [] : goalNotes}
        lines={chosen.lines}
        buffer={chosen.buffer}
        month={claude === "continue" && fromClaude ? fromClaude.effectiveFrom : month}
        skip={() => void skipBudget()}
        approve={() =>
          void run(async () => {
            const latest = confirmed ?? (await confirm(draft));
            if (!latest) return;
            const ok =
              claude === "continue" && fromClaude
                ? await approveVersion(fromClaude, actionToast("Approving your budget…").loading())
                : await approvePlan(latest, flexibleCents);
            if (ok) {
              setApproved(true);
              setStep("does");
            }
          })
        }
      />
    );
  }

  if (active === "does")
    return <DoesStep common={common} next={() => void run(() => afterPlan())} />;

  return (
    <Page
      {...common}
      title="Notifications"
      secondary={finish}
      secondaryLabel="Not now"
      next={() =>
        void run(async () => {
          push?.change(true);
          finish();
        })
      }
      nextLabel="Yes, tell me"
      disabled={pending || !!push?.pending}
    >
      <Lead>Should nohmi notify you about your money?</Lead>
      <Hint>
        nohmi will notify this iPhone when Finances needs you, like a bill that changed or something
        to check. iOS asks for permission next.
      </Hint>
    </Page>
  );

  async function approvePlan(source: FinanceSetupDraft, flexibleCents: number | null) {
    const plan = planNumbers(source, flexibleCents);
    const lines = plan ? budgetLines(source, plan, goalList, options) : null;
    const resources = setupBudgetResources(source, selectedPayday);
    if (!plan || !lines || !resources) {
      actionToast("Review the current pay sources before approving.").error();
      return false;
    }
    if (!goalsReady || reviewedGoals !== goalKey || !resources[0]) return false;
    resources[0] = { ...resources[0], setupGoals: goalReview };
    const input = {
      effectiveFrom: month,
      status: "proposed" as const,
      name: "Monthly plan",
      rationale: "Set up from your confirmed pay, bills, average spending and goals.",
      assumptions: [
        "Pay is the steady pay you confirmed during setup.",
        ...goalNotes.slice(0, 97),
        ...(goalNotes.length > 97
          ? [
              `${goalNotes.length - 97} other goals were left unfunded. See Goals for their current progress.`,
            ]
          : []),
        source.plan.basisMonths
          ? `Flexible spending starts from your average over ${source.plan.basisMonths} ${source.plan.basisMonths === 1 ? "month" : "months"}.`
          : "Flexible spending is the amount you set during setup.",
      ],
      resources,
      allocations: budgetAllocations(lines.lines, lines.buffer, lines.bufferReason),
    };
    if (input.allocations.length > 500) {
      actionToast(
        "This plan has more than 500 lines. Review your recurring payments and goals before approving.",
      ).error();
      return false;
    }
    const id = actionToast("Approving your budget…").loading();
    let intent: FinanceSetupBudgetIntent | undefined;
    try {
      if (!owner) throw new Error("Session unavailable");
      intent = await beginSetupBudgetIntent(owner);
      if (!current()) {
        dismissToast(id);
        return false;
      }
      if (!("create" in intent)) throw new Error("Expected a setup creation key.");
      const created = await api.createFinanceBudget({ ...input, idempotencyKey: intent.create });
      if (created.outcome !== "completed" || !created.data) {
        if (created.outcome === "failed") await finishSetupBudgetIntent(owner, intent);
        if (!current()) {
          dismissToast(id);
          return false;
        }
        actionToast(created.communication.headline || "Your budget wasn’t saved.").error({ id });
        return false;
      }
      return await approveVersion(created.data, id, intent);
    } catch (error) {
      return failedApproval(error, id, intent);
    }
  }

  async function approveVersion(
    version: FinanceBudgetVersion,
    id: string | number,
    intent?: FinanceSetupBudgetIntent,
  ) {
    try {
      const approval = {
        budgetVersionId: version.id,
        expectedVersion: version.version,
        expectedProfileVersionId: version.profileVersionId ?? null,
        approvalSource: "user_instruction" as const,
      };
      if (!owner) throw new Error("Session unavailable");
      intent ??= await beginSetupBudgetIntent(owner, version.id);
      if (!current()) {
        dismissToast(id);
        return false;
      }
      const result = await api.approveFinanceBudget({
        ...approval,
        idempotencyKey: intent.approve,
      });
      if (result.outcome === "completed" || result.outcome === "failed")
        await finishSetupBudgetIntent(owner, intent);
      if (!current()) {
        dismissToast(id);
        return false;
      }
      void client.invalidateQueries({ queryKey: ["finances", owner] });
      if (result.data?.status !== "active" || result.data.id !== version.id) {
        actionToast("Your budget was saved but not approved. Approve it from Plan.").error({ id });
        return false;
      }
      actionToast("Your budget is approved").success({ id });
      return true;
    } catch (error) {
      return failedApproval(error, id, intent, version.id);
    }
  }

  function reviewChangedBudget(versionId?: string) {
    if (versionId) setStaleVersion(versionId);
    setStep("draft");
    setEditing(null);
    setConfirmed(null);
    setConfirmedOmission(null);
    setReviewedGoals(null);
    setBillLimit(billPageSize);
    setPay({});
    setBills({});
    void draftQuery.refetch();
    void budget.refetch();
    void goals.refetch();
  }
  async function failedApproval(
    error: unknown,
    id: string | number,
    intent?: FinanceSetupBudgetIntent,
    versionId?: string,
  ) {
    const uncertain = ["unknown", "in_progress"].includes(writeFailure(error));
    if (owner && intent && !uncertain) await finishSetupBudgetIntent(owner, intent);
    if (!current()) {
      dismissToast(id);
      return false;
    }
    if (uncertain) void recovery.refetch();
    else {
      if (intent) setResolvedAttempt(intent.approve);
      if (isConflict(error)) reviewChangedBudget(versionId);
    }
    actionToast(
      !uncertain && confirmedRejection(error)
        ? `Budget not approved.${rejectionReason(error)}`
        : "Couldn’t confirm your budget was approved. Check Plan before trying again.",
    ).error({ id });
    return false;
  }
}

function PlanStep({
  goalNotes,
  goalsReady,
  omission,
  selectedPayday,
  choosePayday,
  common,
  draft,
  flexible,
  flexibleText,
  setFlexibleText,
  lines,
  month,
  start,
  setMonth,
  existing,
  next,
  skip,
}: {
  common: Omit<PageProps, "title" | "next" | "nextLabel" | "children">;
  goalNotes: string[];
  goalsReady: boolean;
  omission: { label: string; selected: boolean; confirm: () => void; retry: () => void } | null;
  selectedPayday: string | null;
  choosePayday: (id: string) => void;
  draft: FinanceSetupDraft;
  flexible: number | null;
  flexibleText: string | undefined;
  setFlexibleText: (value: string | undefined) => void;
  lines: ReturnType<typeof budgetLines>;
  month: string;
  start: ReturnType<typeof financeSetupBudgetStart>;
  setMonth: (month: string) => void;
  existing: FinanceBudgetVersion["status"] | null;
  next: () => void;
  skip: () => void;
}) {
  const currency = draft.currencyCode;
  const income = draft.plan.incomeMonthlyCents;
  if (existing)
    return (
      <Page {...common} title="Your budget" next={skip} nextLabel="Continue">
        <Lead>You already have a budget.</Lead>
        <Hint>
          {existing === "active"
            ? "Setup keeps it as it is. Change it any time from Plan."
            : "It hasn’t been approved yet. Review it from Plan when you’re ready."}
        </Hint>
      </Page>
    );
  if (draft.unavailableReason)
    return (
      <Page {...common} title="Your budget" next={skip} nextLabel="Review later">
        <Lead>Check your accounts before planning</Lead>
        <Hint>
          {draft.unavailableReason === "stale_source"
            ? "Wait for your bank to finish syncing."
            : draft.unavailableReason === "mixed_currency" ||
                draft.unavailableReason === "unsupported_currency"
              ? `Choose accounts and charges in US dollars in ${inOwnApp("finances", "Settings", "Finances settings")}.`
              : `Check missing dates, ownership and payment details${inOwnApp("finances", "", " in Finances")}.`}
        </Hint>
      </Page>
    );
  const shortfall =
    income !== null && flexible !== null && draft.plan.billsMonthlyCents !== null
      ? draft.plan.billsMonthlyCents + flexible - income
      : null;
  const label = (value: string) =>
    new Date(`${value}-15T12:00:00Z`).toLocaleDateString(undefined, {
      month: "long",
      timeZone: "UTC",
    });
  const monthLabel = label(month);
  const sources = setupPaySources(draft);
  return (
    <Page
      {...common}
      title="Your budget"
      secondary={skip}
      secondaryLabel="Skip for now"
      next={next}
      nextLabel="Looks good"
      disabled={
        common.disabled || !goalsReady || !lines || !setupBudgetResources(draft, selectedPayday)
      }
    >
      <Lead>{`Does this budget for ${monthLabel} look right?`}</Lead>
      <Hint>
        A budget gives each part of your pay a job. Fixed is your bills. Flexible is everyday
        spending, like food and shopping. Goals are what you’re saving for. nohmi filled it in from
        your last few months; tap flexible spending to change it.
      </Hint>
      {!sources.length && income !== null && (
        <Hint>
          Confirm a payday in a spending account to use this budget. Deposits to savings stay in
          your income history.
        </Hint>
      )}
      {sources.length > 1 && (
        <Question
          title="Which payday should this budget use?"
          detail="All confirmed income counts. This date sets the window for cash available before payday."
        >
          {sources.map((row) => (
            <Choice
              key={row.id}
              selected={selectedPayday === row.id}
              label={[
                row.name,
                row.accountLabel,
                row.nextDate ? formatLocalDate(row.nextDate) : null,
                money(row.amountCents, row.currencyCode ?? draft.currencyCode),
              ]
                .filter(Boolean)
                .join(" · ")}
              onPress={() => choosePayday(row.id)}
            />
          ))}
        </Question>
      )}
      <Question
        title="When should it start?"
        detail={
          start.late
            ? `${label(start.thisMonth)} is almost over, so nohmi suggests starting in ${label(start.nextMonth)}.`
            : "The budget starts on the first of the month you pick."
        }
      >
        <Chips
          options={[
            { key: start.thisMonth, label: `This month, ${label(start.thisMonth)}` },
            { key: start.nextMonth, label: `Next month, ${label(start.nextMonth)}` },
          ]}
          selected={month}
          onSelect={setMonth}
        />
      </Question>
      <Stack>
        <EditableAmount
          title="Flexible spending"
          detail={
            draft.plan.basisMonths
              ? `Your average over ${draft.plan.basisMonths} ${draft.plan.basisMonths === 1 ? "month" : "months"}`
              : "Not enough history yet"
          }
          cents={flexible}
          currency={currency}
          suffix=" a month"
          text={flexibleText}
          change={setFlexibleText}
          fixable={draft.plan.flexibleMonthlyCents !== null}
        />
      </Stack>
      {lines ? (
        <BudgetGroups
          lines={lines.lines}
          buffer={lines.buffer}
          bufferReason={lines.bufferReason}
          currency={currency}
        />
      ) : planNumbers(draft, flexible) ? (
        <Hint>
          Can’t tell yet: nohmi needs categorized spending to split your budget. Skip for now; you
          can make one later.
        </Hint>
      ) : (
        <Hint>
          {income === null
            ? "Can’t tell yet: nohmi hasn’t found steady pay, so there’s nothing to budget against. Skip for now; you can make one later."
            : flexible === null && flexibleText !== undefined
              ? "Enter a valid monthly amount, including zero, or reset your edit."
              : flexible === null
                ? "Can’t tell yet: there isn’t a full month of spending to average. Skip for now; you can make one later."
                : `Your bills and flexible spending are ${money(shortfall, currency)} more than your pay. Lower flexible spending, or skip for now.`}
        </Hint>
      )}
      {lines && goalNotes.length > 0 && (
        <Stack>
          {goalNotes.map((note) => (
            <Hint key={note}>{note}</Hint>
          ))}
          {omission && (
            <>
              <Choice
                role="button"
                label="Check goals again"
                selected={false}
                onPress={omission.retry}
                disabled={common.disabled}
              />
              <Choice
                label={omission.label}
                selected={omission.selected}
                onPress={omission.confirm}
                disabled={common.disabled}
              />
            </>
          )}
        </Stack>
      )}
      <ContinueWithClaude month={month} />
    </Page>
  );
}

function Verdict({ draft }: { draft: FinanceSetupDraft }) {
  const t = useTheme();
  const verdict = draft.verdict;
  const [showCalculation, setShowCalculation] = useState(false);
  const [billCount, setBillCount] = useState(12);
  const currency = draft.currencyCode;
  const reasons: Record<string, string> = {
    no_payday: "Confirm your current pay and an upcoming payday to see what’s left.",
    no_balance: "Your checking balance isn’t available yet.",
    no_spending_account: "nohmi can’t tell which account you spend from yet.",
    mixed_currency: "Choose planning accounts and charges in one currency.",
    unsupported_currency: "Setup needs accounts and charges with confirmed US dollar amounts.",
    stale_source: "Waiting for your bank to update all included accounts.",
    missing_source: "Check the account and ownership for each payment.",
    balance_review:
      "Check which pending and settled payments your balance already includes in Cash Flow.",
    incomplete_history: "Review missing statement dates before using this estimate.",
    unconfirmed_schedule: "Check your payment dates and amounts before using this estimate.",
  };
  const steady = draft.pay.filter((row) => row.steady);
  const assumptions = verdict.state === "estimate" ? verdict.assumptions : [];
  const counted = assumptions.filter((row) => row.assumption === "counted_as_spending");
  function explanation() {
    if (verdict.state === "unknown") return reasons[verdict.reason];
    if (verdict.billReviewRequired)
      return "Review the bills due by payday before relying on this estimate.";
    if (verdict.protectedFloorCents) {
      const low = verdict.amountCents + verdict.protectedFloorCents + (verdict.heldCents ?? 0);
      const floor = money(verdict.protectedFloorCents, currency);
      if (low < 0)
        return `Your balance could drop ${money(-low, currency)} below zero. That’s ${money(-verdict.amountCents, currency)} below your ${floor} protected minimum.`;
      return `Your lowest projected balance is ${money(low, currency)}. Your protected minimum is ${floor}.`;
    }
    const afterPayments =
      verdict.balanceCents - (verdict.pendingCents ?? 0) - verdict.billsBeforePaydayCents;
    if (verdict.heldCents)
      return `This leaves out ${money(verdict.heldCents, currency)} you’re holding for your goals until payday.`;
    if (verdict.spendingAccounts && verdict.amountCents !== afterPayments)
      return "This uses your lowest projected balance through payday. Bills come out before deposits on the same day.";
    return verdict.amountCents < 0
      ? `Payments through payday are ${money(-verdict.amountCents, currency)} more than your checking balance.`
      : `${counted.length ? "Your spending balance" : "Your checking balance"}, ${money(verdict.balanceCents, currency)}, less payments through payday.`;
  }
  const found = [
    verdict.state === "estimate"
      ? `${verdict.billsBeforePaydayCount} ${verdict.billsBeforePaydayCount === 1 ? "bill" : "bills"} through payday, ${money(verdict.billsBeforePaydayCents, currency)}`
      : `${draft.bills.length} ${draft.bills.length === 1 ? "bill" : "bills"} found`,
    notSpendingLine(draft.notSpending),
  ].filter((line): line is string => line !== null);
  return (
    <View style={{ gap: spacing.lg }}>
      <View style={{ gap: spacing.sm }}>
        <Text
          testID="setup-draft-badge"
          style={{
            alignSelf: "flex-start",
            color: financeSetupInk(t),
            backgroundColor: financeSetupTint(t),
            borderRadius: 999,
            paddingHorizontal: 10,
            paddingVertical: 3,
            fontSize: 13,
            fontWeight: "700",
            overflow: "hidden",
          }}
        >
          Draft
        </Text>
        <Text
          accessibilityRole="header"
          style={{ color: t.ink, fontSize: 30, fontWeight: "700", letterSpacing: -0.6 }}
        >
          {setupVerdictLine(draft) ?? "Can’t tell yet"}
        </Text>
        <Text style={{ color: t.secondary, fontSize: 16, lineHeight: 22 }}>{explanation()}</Text>
      </View>
      <View style={{ gap: spacing.sm }}>
        <Text style={{ color: t.ink, fontSize: 17, fontWeight: "600" }}>What nohmi found</Text>
        {found.map((line) => (
          <View key={line} style={{ flexDirection: "row", gap: spacing.sm, alignItems: "center" }}>
            <Icon name="check" size={18} color={financeSetupInk(t)} />
            <Text style={{ flex: 1, color: t.ink, fontSize: 16, lineHeight: 22 }}>{line}</Text>
          </View>
        ))}
      </View>
      {verdict.state === "estimate" && verdict.spendingAccounts && (
        <View style={{ gap: spacing.sm }}>
          <TextButton
            label={showCalculation ? "Hide calculation" : "How was this calculated?"}
            onPress={() => setShowCalculation(!showCalculation)}
          />
          {showCalculation && (
            <>
              <Hint>Payments due on payday count before the deposit arrives.</Hint>
              {verdict.spendingAccounts.map((row) => (
                <Hint key={row.id}>
                  {row.name} · {row.shareBps / 100}% · {money(row.amountCents, currency)} ·{" "}
                  {relativeTime(row.asOf)}
                </Hint>
              ))}
              {(verdict.pendingCents ?? 0) > 0 && (
                <Hint>
                  Pending payments reserved · {money(verdict.pendingCents ?? 0, currency)}
                </Hint>
              )}
              {(verdict.reflectedCents ?? 0) > 0 && (
                <Hint>
                  Already paid and included in your balance ·{" "}
                  {money(verdict.reflectedCents ?? 0, currency)}
                </Hint>
              )}
              {verdict.remainingBills?.slice(0, billCount).map((row) => (
                <Hint key={row.key}>
                  {formatLocalDate(row.date)} · {row.name} · {money(row.amountCents, currency)}
                </Hint>
              ))}
              {(verdict.remainingBills?.length ?? 0) > billCount && (
                <TextButton
                  label="Show more payments"
                  onPress={() => setBillCount((n) => n + 12)}
                />
              )}
            </>
          )}
        </View>
      )}
      {verdict.state === "estimate" && verdict.cardBalancesExcluded && (
        <Hint>This doesn’t subtract what you owe on your credit cards yet.</Hint>
      )}
      {assumptions.map((row) => (
        <View
          key={row.accountId}
          testID={`setup-assumption-${row.accountId}`}
          style={{ flexDirection: "row", gap: spacing.sm, alignItems: "center" }}
        >
          <View style={{ flex: 1 }}>
            <Hint>
              {row.assumption === "counted_as_spending"
                ? `Counting ${row.name} as spending money because there’s no checking account with it.`
                : `Left out ${row.name}: nohmi can’t tell what kind of account it is.`}
            </Hint>
          </View>
          <Choice
            label="Change"
            role="button"
            selected={false}
            onPress={() =>
              router.push({ pathname: "/finance-account", params: { id: row.accountId } })
            }
          />
        </View>
      ))}
      {draft.source === "syncing" && <Hint>Your bank is still syncing, so this may change.</Hint>}
      {!steady.length && draft.pay.length > 0 && (
        <Hint>Your pay looks irregular, so the plan can’t be filled in from it yet.</Hint>
      )}
    </View>
  );
}

function PayCard({
  row,
  currency,
  asOf,
  decision,
  required,
  change,
}: {
  required: boolean | undefined;
  row: FinanceSetupPay;
  currency: string | null;
  asOf: string;
  decision?: Decision;
  change: (next: Decision) => void;
}) {
  const t = useTheme();
  const [fixing, setFixing] = useState(
    () => invalidCorrection(decision) || (!!decision?.nextDate && decision.nextDate <= asOf),
  );
  const amount =
    decision?.amountText !== undefined ? setupAmount(decision.amountText) : row.amountCents;
  const date = decision?.nextDate ?? row.nextDate;
  const regular = row.cadence !== "irregular";
  const needsDate = regular && (!row.nextDate || row.nextDate <= asOf || !date || date <= asOf);
  const days = decision?.semimonthlyDays ?? row.payCalendarDays;
  const cadence = setupPayCadence(row, decision);
  const dayField = (index: 0 | 1) => (
    <Field
      label={index ? "Second monthly payday" : "First monthly payday"}
      value={String(days?.[index] || "")}
      onChangeText={(value) => {
        if (!/^\d{0,2}$/.test(value)) return;
        const next: [number, number] = [days?.[0] ?? 0, days?.[1] ?? 0];
        next[index] = Number(value);
        change({ ...decision, keep: true, semimonthlyDays: next });
      }}
      placeholder={index ? "15" : "1"}
    />
  );
  return (
    <View style={[card(t), { gap: spacing.md }]}>
      <View style={{ gap: 4 }}>
        <Text style={{ color: t.ink, fontSize: 18, fontWeight: "600" }}>{row.name}</Text>
        <Text style={{ color: t.secondary, fontSize: 15 }}>
          {`${money(amount, currency)} ${cadenceCopy[cadence]} · ${row.steady ? "Steady" : "Irregular"}`}
        </Text>
        <Text style={{ color: t.secondary, fontSize: 15 }}>
          {date && isLocalDate(date) && date > asOf
            ? `Expected payday ${formatLocalDate(date)}`
            : "Upcoming payday unknown"}
        </Text>
      </View>
      {!!(row.lastDate || row.accountLabel) && (
        <Hint>
          {[row.lastDate ? `Last deposit ${formatLocalDate(row.lastDate)}` : null, row.accountLabel]
            .filter(Boolean)
            .join(" · ")}
        </Hint>
      )}
      {row.transition && (
        <Hint>
          {
            {
              payroll_switch: "Payroll provider change confirmed",
              job_change: "Job change confirmed",
              concurrent: "Separate current jobs confirmed",
              split_deposit: "Split paycheck confirmed",
            }[row.transition.kind]
          }
          {row.transition.effectiveDate ? ` · ${row.transition.effectiveDate}` : ""}
        </Hint>
      )}
      {!required && (
        <View style={{ flexDirection: "row", gap: spacing.sm }}>
          <Choice
            label="This is my pay"
            selected={decision?.keep === true}
            onPress={() => change({ ...decision, keep: true })}
          />
          <Choice
            label="Not my pay"
            selected={decision?.keep === false}
            onPress={() => change({ keep: false })}
          />
        </View>
      )}
      {decision?.keep &&
        (fixing || needsDate || invalidCorrection(decision) ? (
          <>
            <Fixes
              amountLabel="Amount"
              dateLabel="Next payday"
              amount={row.amountCents}
              date={row.nextDate}
              decision={decision}
              after={regular ? asOf : undefined}
              change={change}
            />
            {row.cadence === "biweekly" && !decision.semimonthlyDays && (
              <TextButton
                label="I’m paid twice a month"
                onPress={() => change({ ...decision, keep: true, semimonthlyDays: [0, 0] })}
              />
            )}
            {cadence === "semimonthly" && (
              <>
                {dayField(0)}
                {dayField(1)}
                <Hint>
                  Use 31 for the last day of each month. Your next payday must match one of these
                  days.
                </Hint>
              </>
            )}
          </>
        ) : (
          <TextButton label="Fix amount or day" onPress={() => setFixing(true)} />
        ))}
    </View>
  );
}

/** What nohmi calls a bill, in the same words wherever setup asks about one. */
function BillMeaning() {
  return (
    <Hint>
      A bill is something you’re charged for on a schedule, like rent, your phone, insurance or a
      subscription. Groceries, eating out, card payments and transfers aren’t bills. nohmi keeps
      money for your bills when it works out what’s left to spend.
    </Hint>
  );
}

/** Why nohmi listed this bill: the charges it saw, and the account they came from. */
function billEvidence(row: FinanceSetupBill) {
  const dates = (row.recentCharges ?? []).map((charge) => formatLocalDate(charge.date));
  const charged = dates.length
    ? `Charged ${dates.length > 1 ? `${dates.slice(0, -1).join(", ")} and ${dates.at(-1)}` : dates[0]}`
    : null;
  return [charged, row.accountLabel].filter(Boolean).join(" · ");
}

/** A grey row with a chevron: opens the search for a bill nohmi missed. */
function AddAnotherRow({ onPress }: { onPress: () => void }) {
  const t = useTheme();
  return (
    <RowPressable
      accessibilityRole="button"
      accessibilityHint="Search your charges for a bill nohmi missed"
      onPress={onPress}
      style={({ pressed }) => [
        card(t),
        {
          flexDirection: "row",
          alignItems: "center",
          gap: spacing.md,
          minHeight: 56,
          paddingVertical: spacing.md,
          opacity: pressed ? 0.6 : 1,
        },
      ]}
    >
      <Icon name="add" size={20} color={t.secondary} />
      <Text style={{ flex: 1, color: t.ink, fontSize: 16, fontWeight: "600" }}>
        Add another one
      </Text>
      <Chevron />
    </RowPressable>
  );
}

function BillRow({
  row,
  currency,
  changed,
  decision,
  change,
}: {
  row: FinanceSetupBill;
  changed: boolean;
  currency: string | null;
  decision: Decision;
  change: (next: Decision) => void;
}) {
  const t = useTheme();
  const [fixing, setFixing] = useState(() => invalidCorrection(decision));
  const amount =
    decision.amountText !== undefined ? setupAmount(decision.amountText) : row.amountCents;
  const date = decision.nextDate ?? row.nextDate;
  const why = billEvidence(row);
  return (
    <View style={{ gap: spacing.sm }}>
      <View style={{ flexDirection: "row", alignItems: "center", gap: spacing.md }}>
        <Pressable
          accessibilityRole="checkbox"
          accessibilityLabel={`${row.name} is a bill`}
          accessibilityState={{ checked: decision.keep }}
          onPress={() => change(decision.keep ? { keep: false } : { keep: true })}
          hitSlop={8}
          style={{
            width: 28,
            height: 28,
            borderRadius: 8,
            borderWidth: 2,
            borderColor: decision.keep ? financeSetupPrimary : t.line,
            backgroundColor: decision.keep ? financeSetupPrimary : "transparent",
            alignItems: "center",
            justifyContent: "center",
          }}
        >
          {decision.keep && <Icon name="check" size={16} color="#ffffff" />}
        </Pressable>
        <RowPressable
          accessibilityRole="button"
          accessibilityLabel={`Fix ${row.name}`}
          disabled={!decision.keep}
          onPress={() => setFixing(!fixing || invalidCorrection(decision))}
          style={{
            flex: 1,
            minHeight: 44,
            justifyContent: "center",
            opacity: decision.keep ? 1 : 0.5,
          }}
        >
          <Text style={{ color: t.ink, fontSize: 16, fontWeight: "600" }}>{row.name}</Text>
          <Text style={{ color: t.secondary, fontSize: 14 }}>
            {`${money(amount, currency)} ${cadenceCopy[row.cadence]}${date && isLocalDate(date) ? ` · next ${formatLocalDate(date)}` : " · due date unknown"}`}
          </Text>
          {!!why && <Text style={{ color: t.secondary, fontSize: 14 }}>{why}</Text>}
        </RowPressable>
      </View>
      {changed && (
        <>
          <Hint>This bill changed since your last edit. Check the amount and date again.</Hint>
          <TextButton label={`Use updated ${row.name}`} onPress={() => change({ keep: true })} />
        </>
      )}
      {(fixing || invalidCorrection(decision)) && decision.keep && (
        <Fixes
          amountLabel="Amount"
          dateLabel="Next due"
          amount={row.amountCents}
          date={row.nextDate}
          decision={decision}
          change={change}
        />
      )}
    </View>
  );
}

function Fixes({
  amountLabel,
  dateLabel,
  amount,
  date,
  after,
  decision,
  change,
}: {
  amountLabel: string;
  dateLabel: string;
  amount: number;
  date: string | null;
  after?: string | undefined;
  decision: Decision;
  change: (next: Decision) => void;
}) {
  const t = useTheme();
  const amountText = decision.amountText ?? (amount / 100).toFixed(2);
  const dateText = decision.nextDate ?? date ?? "";
  const dateError =
    (after !== undefined || decision.nextDate !== undefined) &&
    (!isLocalDate(dateText) || (after !== undefined && dateText <= after));
  const input = {
    borderWidth: 1,
    borderColor: t.line,
    borderRadius: 12,
    paddingHorizontal: 12,
    minHeight: 44,
    color: t.ink,
    fontSize: 16,
  } as const;
  return (
    <View style={{ gap: spacing.sm }}>
      <Text style={{ color: t.secondary, fontSize: 14 }}>{amountLabel}</Text>
      <TextInput
        accessibilityLabel={amountLabel}
        value={amountText}
        keyboardType="decimal-pad"
        onChangeText={(value) => change({ ...decision, amountText: value })}
        style={input}
      />
      {setupAmount(amountText) === null && (
        <Hint>Enter an amount greater than zero with up to two decimal places.</Hint>
      )}
      {(date !== null || after !== undefined) && (
        <>
          <Text style={{ color: t.secondary, fontSize: 14 }}>{`${dateLabel} (YYYY-MM-DD)`}</Text>
          <TextInput
            accessibilityLabel={dateLabel}
            value={dateText}
            autoCapitalize="none"
            onChangeText={(value) => change({ ...decision, nextDate: value })}
            style={input}
          />
          {dateError && (
            <Hint>
              {after
                ? "Use an upcoming date in YYYY-MM-DD format."
                : "Use a valid date in YYYY-MM-DD format."}
            </Hint>
          )}
        </>
      )}
      {(decision.amountText !== undefined ||
        decision.nextDate !== undefined ||
        decision.semimonthlyDays) && (
        <TextButton label="Reset changes" onPress={() => change({ keep: true })} />
      )}
    </View>
  );
}

function EditableAmount({
  title,
  detail,
  cents,
  currency,
  suffix,
  text,
  change,
  fixable,
}: {
  title: string;
  detail: string;
  cents: number | null;
  currency: string | null;
  suffix: string;
  text: string | undefined;
  change: (value: string | undefined) => void;
  fixable: boolean;
}) {
  const t = useTheme();
  const [editing, setEditing] = useState(text !== undefined && cents === null);
  const showField = editing || (text !== undefined && cents === null);
  return (
    <View style={{ gap: spacing.sm }}>
      <Line
        title={title}
        detail={detail}
        value={cents === null ? "Can’t tell yet" : `${money(cents, currency)}${suffix}`}
        {...(fixable ? { onPress: () => setEditing(!editing) } : {})}
      />
      {showField && (
        <TextInput
          accessibilityLabel={title}
          value={text ?? (cents === null ? "" : (cents / 100).toFixed(2))}
          keyboardType="decimal-pad"
          onChangeText={change}
          style={{
            borderWidth: 1,
            borderColor: t.line,
            borderRadius: 12,
            paddingHorizontal: 12,
            minHeight: 44,
            color: t.ink,
            fontSize: 16,
          }}
        />
      )}
      {text !== undefined && (
        <TextButton label="Reset flexible spending" onPress={() => change(undefined)} />
      )}
    </View>
  );
}
