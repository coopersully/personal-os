import {
  deriveFinanceOnboardingReadiness,
  type FinanceAccount,
  type FinanceOnboardingBlocker,
  type FinanceSetupBill,
  type FinanceSetupDraft,
  type FinanceSetupPay,
} from "@personal-os/domain";
import { useQueryClient } from "@tanstack/react-query";
import { randomUUID } from "expo-crypto";
import { router } from "expo-router";
import { type ReactNode, useRef, useState } from "react";
import { ActivityIndicator, Pressable, Text, TextInput, View } from "react-native";
import { toast } from "sonner-native";
import { GuidedSetupPage } from "../../components/guided-setup-page";
import { Icon } from "../../components/icons";
import { SetupAvatarMotion } from "../../components/setup-avatar";
import { spacing, useTheme } from "../../theme";
import { useFinancePush } from "../notifications/finance-push-provider";
import { amountCents, useCurrentSession } from "./budget-write";
import { useFinance, useFinanceRead } from "./data";
import { confirmedRejection, rejectionReason } from "./mutations";
import { formatLocalDate, formatMoney } from "./presentation";
import { FinanceSetupFinished, type FinishedSummary } from "./setup-finished";

/** Finances' setup colours: a mint field behind the Finances green. */
export const financeSetupAccent = "#a8e3c2";
export const financeSetupPrimary = "#007f3d";

type Step = "accounts" | "draft" | "pay" | "bills" | "moves" | "plan" | "notify";
type Decision = { keep: boolean; amountCents?: number; nextDate?: string };
type Decisions = Record<string, Decision>;

const blockerCopy: Partial<Record<FinanceOnboardingBlocker, string>> = {
  source_required: "Link a bank in Accounts to finish setup.",
  ownership_required: "Confirm which accounts are yours to finish setup.",
  source_unavailable: "Your bank connection needs attention before setup can finish.",
};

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

function leave() {
  if (router.canGoBack()) router.back();
  else router.replace("/finances");
}

const money = (cents: number | null, currency: string | null) =>
  cents === null ? "Can’t tell yet" : formatMoney(cents / 100, currency);

/**
 * Guided Finances setup: nohmi shows what it found in synced accounts and the person confirms it.
 * Every ask is yes/no with nohmi's answer filled in; a fix edits a found value, never a blank one.
 */
export function FinanceSetupFlow() {
  const { api, owner } = useFinance();
  const client = useQueryClient();
  const current = useCurrentSession();
  const push = useFinancePush();
  const draftQuery = useFinanceRead(["setup-draft"], (api) => api.getFinanceSetupDraft());
  const onboarding = useFinanceRead(["onboarding"], (api) => api.getFinanceOnboarding());
  const accounts = useFinanceRead(["accounts"], (api) => api.listFinanceAccounts());
  const budget = useFinanceRead(["budget"], (api) => api.getFinanceBudget());
  const [step, setStep] = useState<Step | null>(null);
  const [pay, setPay] = useState<Decisions>({});
  const [bills, setBills] = useState<Decisions>({});
  const [flexible, setFlexible] = useState<number | null | undefined>(undefined);
  const [confirmed, setConfirmed] = useState<FinanceSetupDraft | null>(null);
  const [approved, setApproved] = useState(false);
  const [finished, setFinished] = useState<FinishedSummary | null>(null);
  const [pending, setPending] = useState(false);
  const busy = useRef(false);
  const keys = useRef(new Map<string, string>());
  const draft = confirmed ?? draftQuery.data;

  if (finished) return <FinanceSetupFinished summary={finished} />;
  if (!draft || !onboarding.data) {
    const failed = draftQuery.isError || onboarding.isError;
    return (
      <Page
        step={0}
        title="Finances"
        back={leave}
        backLabel="Later"
        secondary={leave}
        secondaryLabel="Finish later"
        next={() => {
          void draftQuery.refetch();
          void onboarding.refetch();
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

  const unowned = (accounts.data?.accounts ?? []).filter(
    (account) =>
      account.provider !== "manual" &&
      account.includeInPlanning &&
      account.ownershipType === "unknown",
  );
  const steps: Step[] = [
    ...(onboarding.data.source.state === "ownership_required" && unowned.length
      ? (["accounts"] as const)
      : []),
    "draft",
    ...(draft.pay.length ? (["pay"] as const) : []),
    ...(draft.bills.length ? (["bills"] as const) : []),
    ...(draft.notSpending.items.length ? (["moves"] as const) : []),
    "plan",
    ...(push && !push.enabled ? (["notify"] as const) : []),
  ];
  const active = step && steps.includes(step) ? step : (steps[0] as Step);
  const index = steps.indexOf(active);
  const go = (offset: number) => setStep(steps[index + offset] ?? active);
  const back = index === 0 ? leave : () => go(-1);
  const backLabel = index === 0 ? "Later" : "Back";

  const keyFor = (slot: string) => {
    const key = keys.current.get(slot) ?? randomUUID();
    keys.current.set(slot, key);
    return key;
  };

  /** Saves every pay and bill answer at once; resolves the saved draft only when confirmed. */
  async function confirm(source: FinanceSetupDraft): Promise<FinanceSetupDraft | null> {
    const input = {
      pay: source.pay.map((row) => ({
        id: row.id,
        revision: row.revision,
        ...(pay[row.id] ?? { keep: true }),
      })),
      bills: source.bills.map((row) => ({
        id: row.id,
        revision: row.revision,
        ...(bills[row.id] ?? { keep: true }),
      })),
    };
    const slot = `${owner}:confirm:${JSON.stringify(input)}`;
    const id = toast.loading("Saving what you confirmed…");
    try {
      const result = await api.confirmFinanceSetupDraft({
        ...input,
        idempotencyKey: keyFor(slot),
      });
      keys.current.delete(slot);
      if (!current()) {
        toast.dismiss(id);
        return null;
      }
      setConfirmed(result.draft);
      client.setQueryData(["finances", owner, "setup-draft"], result.draft);
      void client.invalidateQueries({ queryKey: ["finances", owner] });
      toast.success("Saved what you confirmed", { id });
      return result.draft;
    } catch (error) {
      const rejected = confirmedRejection(error);
      if (rejected) keys.current.delete(slot);
      if (!current()) {
        toast.dismiss(id);
        return null;
      }
      if (rejected && error.status === 409) {
        setConfirmed(null);
        setPay({});
        setBills({});
        void draftQuery.refetch();
        toast.error("Something changed since this was shown. Nothing was saved; check again.", {
          id,
        });
        setStep("draft");
      } else
        toast.error(
          rejected
            ? `Not saved.${rejectionReason(error)}`
            : "Couldn’t confirm this was saved. Try again; it won’t be saved twice.",
          { id },
        );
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
  /** The step after this one; the plan is always built from saved answers. */
  const forward = () =>
    steps[index + 1] === "plan" ? void run(() => confirmAndGo("plan")) : go(1);

  async function finish() {
    const id = toast.loading("Finishing setup…");
    try {
      const snapshot = await api.getFinanceOnboarding();
      let next = snapshot;
      if (snapshot.completedAt === null) {
        const answers = snapshot.questions.flatMap((question) =>
          question.disposition === "unreviewed"
            ? [{ questionId: question.questionId, disposition: "unknown" as const }]
            : [],
        );
        const saveSlot = `${owner}:save:${snapshot.revision}`;
        next = await api.saveFinanceOnboardingAnswers({
          expectedRevision: snapshot.revision,
          idempotencyKey: keyFor(saveSlot),
          answers,
          displayPreferencesReviewed: true,
          automationChoice: "later",
        });
        keys.current.delete(saveSlot);
        const readiness = deriveFinanceOnboardingReadiness(next);
        if (!readiness.canComplete) {
          if (!current()) return void toast.dismiss(id);
          client.setQueryData(["finances", owner, "onboarding"], next);
          const reason = readiness.blockers.map((blocker) => blockerCopy[blocker]).find(Boolean);
          toast.error(reason ?? "Setup isn’t finished yet. Check your accounts and try again.", {
            id,
          });
          return;
        }
        const finishSlot = `${owner}:complete:${next.revision}`;
        next = await api.completeFinanceOnboarding({
          expectedRevision: next.revision,
          idempotencyKey: keyFor(finishSlot),
          automationChoice: "later",
        });
        keys.current.delete(finishSlot);
      }
      if (!current()) return void toast.dismiss(id);
      client.setQueryData(["finances", owner, "onboarding"], next);
      void client.invalidateQueries({ queryKey: ["finances", owner] });
      if (!next.completedAt) {
        toast.info("Setup is still pending", { id });
        return;
      }
      toast.success("Setup finished", { id });
      const latest = confirmed ?? (draft as FinanceSetupDraft);
      setFinished({
        verdict: latest.verdict,
        currencyCode: latest.currencyCode,
        payCount: latest.pay.filter((row) => (pay[row.id] ?? { keep: true }).keep).length,
        billCount: latest.bills.filter((row) => (bills[row.id] ?? { keep: true }).keep).length,
        planApproved: approved,
      });
    } catch (error) {
      if (!current()) return void toast.dismiss(id);
      toast.error(
        confirmedRejection(error)
          ? `Setup not finished.${rejectionReason(error)}`
          : "Couldn’t confirm setup finished. Try again.",
        { id },
      );
    }
  }

  /** Called only inside `run`, so it finishes directly instead of starting another run. */
  async function afterPlan() {
    if (steps.includes("notify")) setStep("notify");
    else await finish();
  }

  const common = {
    step: index,
    back,
    backLabel,
    secondary: leave,
    secondaryLabel: "Finish later",
    disabled: pending,
  };

  if (active === "accounts")
    return (
      <Page {...common} title="Your accounts" next={() => go(1)} nextLabel="Continue">
        <Lead>Are these accounts yours alone?</Lead>
        <Hint>nohmi counts only your share of each balance.</Hint>
        {unowned.map((account) => (
          <OwnershipCard key={account.id} account={account} />
        ))}
      </Page>
    );

  if (active === "draft")
    return draft.source === "none" ? (
      <Page
        {...common}
        title="Finances"
        next={() => router.push("/finances/accounts")}
        nextLabel="Link a bank"
      >
        <Lead>Link a bank to start.</Lead>
        <Hint>
          nohmi sets up Finances from your synced accounts, so there’s nothing to check yet.
        </Hint>
      </Page>
    ) : (
      <Page
        {...common}
        title="Finances"
        secondary={() => void run(() => confirmAndGo("plan"))}
        secondaryLabel="Looks right, skip"
        next={forward}
        nextLabel="Check these"
      >
        <Verdict draft={draft} />
      </Page>
    );

  if (active === "pay")
    return (
      <Page {...common} title="Pay" next={forward} nextLabel="Continue">
        <Lead>{draft.pay.length === 1 ? "Is this your pay?" : "Are these your pay?"}</Lead>
        {draft.pay.map((row) => (
          <PayCard
            key={row.id}
            row={row}
            currency={draft.currencyCode}
            decision={pay[row.id] ?? { keep: true }}
            change={(next) => setPay({ ...pay, [row.id]: next })}
          />
        ))}
      </Page>
    );

  if (active === "bills") {
    const edited = Object.keys(bills).length > 0;
    return (
      <Page
        {...common}
        title="Bills"
        next={forward}
        nextLabel={edited ? "Continue" : "All correct"}
      >
        <Lead>{`${draft.bills.length} ${draft.bills.length === 1 ? "bill" : "bills"} found. All correct?`}</Lead>
        <Hint>Untick anything that isn’t a bill. Tap one to fix it.</Hint>
        <Stack>
          {draft.bills.map((row) => (
            <BillRow
              key={row.id}
              row={row}
              currency={draft.currencyCode}
              decision={bills[row.id] ?? { keep: true }}
              change={(next) => setBills({ ...bills, [row.id]: next })}
            />
          ))}
        </Stack>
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
        next={() => void run(() => confirmAndGo(steps[index + 1] ?? "plan"))}
        nextLabel="Correct"
      >
        <Lead>{`nohmi won’t count ${parts.join(", ")} as spending. Correct?`}</Lead>
        <Hint>These moved money between your own accounts, paid a card or came back to you.</Hint>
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

  if (active === "plan")
    return (
      <PlanStep
        common={common}
        draft={draft}
        flexible={flexible === undefined ? draft.plan.flexibleMonthlyCents : flexible}
        setFlexible={setFlexible}
        existing={budget.data?.data ? budget.data.data.status : null}
        approve={() =>
          run(async () => {
            const latest = confirmed ?? (await confirm(draft));
            if (!latest) return;
            const ok = await approvePlan(latest, flexible ?? latest.plan.flexibleMonthlyCents);
            if (ok) {
              setApproved(true);
              await afterPlan();
            }
          })
        }
        skip={() =>
          run(async () => {
            if (confirmed || (await confirm(draft))) await afterPlan();
          })
        }
      />
    );

  return (
    <Page
      {...common}
      title="Notifications"
      secondary={() => void run(() => finish())}
      secondaryLabel="Not now"
      next={() =>
        void run(async () => {
          push?.change(true);
          await finish();
        })
      }
      nextLabel="Yes, tell me"
      disabled={pending || !!push?.pending}
    >
      <Lead>Tell you when this changes?</Lead>
      <Hint>
        nohmi will notify this iPhone when Finances needs you, like a bill that changed or something
        to check. iOS asks for permission next.
      </Hint>
    </Page>
  );

  async function approvePlan(source: FinanceSetupDraft, flexibleCents: number | null) {
    const plan = planNumbers(source, flexibleCents);
    const split = plan ? planAllocations(source, plan) : null;
    if (!plan || !split) return false;
    const month = source.asOf.slice(0, 7);
    const input = {
      effectiveFrom: month,
      status: "proposed" as const,
      name: "Monthly plan",
      rationale: "Set up from your confirmed pay, bills and average spending.",
      assumptions: [
        "Pay is the steady pay you confirmed during setup.",
        source.plan.basisMonths
          ? `Flexible spending starts from your average over ${source.plan.basisMonths} ${source.plan.basisMonths === 1 ? "month" : "months"}.`
          : "Flexible spending is the amount you set during setup.",
      ],
      resources: [{ key: "Pay", kind: "income" as const, amount: plan.income / 100 }],
      allocations: [
        ...split.map((row) => ({
          key: row.name,
          kind: "spending" as const,
          categoryId: row.categoryId,
          amount: row.cents / 100,
        })),
        ...(plan.buffer > 0
          ? [{ key: "Buffer", kind: "buffer" as const, amount: plan.buffer / 100 }]
          : []),
      ],
    };
    const slot = `${owner}:plan:${JSON.stringify(input)}`;
    const id = toast.loading("Approving your plan…");
    try {
      const created = await api.createFinanceBudget({ ...input, idempotencyKey: keyFor(slot) });
      if (created.outcome !== "completed" || !created.data) {
        if (created.outcome === "failed") keys.current.delete(slot);
        if (!current()) {
          toast.dismiss(id);
          return false;
        }
        toast.error(created.communication.headline || "Your plan wasn’t saved.", { id });
        return false;
      }
      keys.current.delete(slot);
      const version = created.data;
      const approveSlot = `${owner}:approve:${version.id}`;
      const result = await api.approveFinanceBudget({
        budgetVersionId: version.id,
        expectedVersion: version.version,
        expectedProfileVersionId: version.profileVersionId ?? null,
        approvalSource: "user_instruction",
        idempotencyKey: keyFor(approveSlot),
      });
      keys.current.delete(approveSlot);
      if (!current()) {
        toast.dismiss(id);
        return false;
      }
      void client.invalidateQueries({ queryKey: ["finances", owner] });
      if (result.data?.status !== "active" || result.data.id !== version.id) {
        toast.error("Your plan was saved but not approved. Approve it from Plan.", { id });
        return false;
      }
      toast.success("Your plan is approved", { id });
      return true;
    } catch (error) {
      if (!current()) {
        toast.dismiss(id);
        return false;
      }
      toast.error(
        confirmedRejection(error)
          ? `Plan not approved.${rejectionReason(error)}`
          : "Couldn’t confirm your plan was approved. Check Plan before trying again.",
        { id },
      );
      return false;
    }
  }
}

/** Monthly cents for the Balanced plan, or null when pay is unknown or does not cover it. */
export function planNumbers(draft: FinanceSetupDraft, flexibleCents: number | null) {
  const income = draft.plan.incomeMonthlyCents;
  if (income === null || flexibleCents === null) return null;
  const buffer = income - draft.plan.billsMonthlyCents - flexibleCents;
  if (buffer < 0) return null;
  return { income, bills: draft.plan.billsMonthlyCents, flexible: flexibleCents, buffer };
}

/** Splits `total` cents by `weights` so the parts are whole cents that add up exactly. */
function spread(total: number, weights: readonly number[]) {
  const sum = weights.reduce((acc, value) => acc + value, 0);
  if (total <= 0) return weights.map(() => 0);
  if (sum <= 0) return null;
  const exact = weights.map((weight) => (total * weight) / sum);
  const parts = exact.map(Math.floor);
  let left = total - parts.reduce((acc, value) => acc + value, 0);
  const order = exact
    .map((value, index) => ({ index, rest: value - Math.floor(value) }))
    .sort((a, b) => b.rest - a.rest || a.index - b.index);
  for (const { index } of order) {
    if (left <= 0) break;
    parts[index] = (parts[index] ?? 0) + 1;
    left -= 1;
  }
  return parts;
}

/**
 * One spending allocation per category, splitting the confirmed bills and flexible totals by how
 * the person actually spent in each category. Null when a non-zero total has no categorized
 * spending to split it by, because a budget allocation must name a category.
 */
export function planAllocations(
  draft: FinanceSetupDraft,
  numbers: NonNullable<ReturnType<typeof planNumbers>>,
) {
  const rows = draft.plan.categories;
  const bills = spread(
    numbers.bills,
    rows.map((row) => row.billsMonthlyCents),
  );
  const flexible = spread(
    numbers.flexible,
    rows.map((row) => row.flexibleMonthlyCents),
  );
  if (!bills || !flexible) return null;
  return rows
    .map((row, index) => ({
      categoryId: row.categoryId,
      name: row.name,
      cents: (bills[index] ?? 0) + (flexible[index] ?? 0),
    }))
    .filter((row) => row.cents > 0);
}

function PlanStep({
  common,
  draft,
  flexible,
  setFlexible,
  existing,
  approve,
  skip,
}: {
  common: Omit<PageProps, "title" | "next" | "nextLabel" | "children">;
  draft: FinanceSetupDraft;
  flexible: number | null;
  setFlexible: (value: number | null) => void;
  existing: string | null;
  approve: () => void;
  skip: () => void;
}) {
  const t = useTheme();
  const currency = draft.currencyCode;
  const numbers = planNumbers(draft, flexible);
  const allocations = numbers ? planAllocations(draft, numbers) : null;
  const income = draft.plan.incomeMonthlyCents;
  if (existing)
    return (
      <Page {...common} title="Your plan" next={skip} nextLabel="Continue">
        <Lead>You already have a plan.</Lead>
        <Hint>
          {existing === "active"
            ? "Setup keeps it as it is. Change it any time from Plan."
            : "It hasn’t been approved yet. Review it from Plan when you’re ready."}
        </Hint>
      </Page>
    );
  const shortfall =
    income !== null && flexible !== null ? draft.plan.billsMonthlyCents + flexible - income : null;
  return (
    <Page
      {...common}
      title="Your plan"
      secondary={skip}
      secondaryLabel="Skip for now"
      next={approve}
      nextLabel="Approve"
      disabled={common.disabled || !allocations}
    >
      <Stack>
        <Line title="Period" detail="Starts on the 1st of each month" value="Monthly" />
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
          change={setFlexible}
          fixable={draft.plan.flexibleMonthlyCents !== null}
        />
        <Line
          title="Style"
          detail="Bills first, then flexible spending. Anything left stays as a buffer."
          value="Balanced"
        />
      </Stack>
      {numbers && allocations ? (
        <Text style={{ color: t.secondary, fontSize: 15, lineHeight: 21 }}>
          {`Pay ${money(numbers.income, currency)} · bills ${money(numbers.bills, currency)} · buffer ${money(numbers.buffer, currency)} a month. Split across ${allocations.length} ${allocations.length === 1 ? "category" : "categories"} the way you spend now.`}
        </Text>
      ) : numbers ? (
        <Hint>
          Can’t tell yet: nohmi needs categorized spending to split your plan. Skip for now; you can
          make a plan later.
        </Hint>
      ) : (
        <Hint>
          {income === null
            ? "Can’t tell yet: nohmi hasn’t found steady pay, so there’s nothing to plan against. Skip for now; you can make a plan later."
            : flexible === null
              ? "Can’t tell yet: there isn’t a full month of spending to average. Skip for now; you can make a plan later."
              : `Your bills and flexible spending are ${money(shortfall, currency)} more than your pay. Lower flexible spending, or skip for now.`}
        </Hint>
      )}
    </Page>
  );
}

function Verdict({ draft }: { draft: FinanceSetupDraft }) {
  const t = useTheme();
  const verdict = draft.verdict;
  const currency = draft.currencyCode;
  const reasons: Record<string, string> = {
    no_payday: "nohmi hasn’t found a regular payday yet.",
    no_balance: "Your checking balance isn’t available yet.",
    no_spending_account: "nohmi can’t tell which account you spend from yet.",
    mixed_currency: "Your accounts use more than one currency.",
  };
  const steady = draft.pay.filter((row) => row.steady);
  const assumptions = verdict.state === "estimate" ? verdict.assumptions : [];
  const counted = assumptions.filter((row) => row.assumption === "counted_as_spending");
  const found = [
    draft.pay.length
      ? `Pay: ${draft.pay
          .slice(0, 2)
          .map(
            (row) => `${row.name}, ${money(row.amountCents, currency)} ${cadenceCopy[row.cadence]}`,
          )
          .join("; ")}`
      : "No pay found yet",
    verdict.state === "estimate"
      ? `${verdict.billsBeforePaydayCount} ${verdict.billsBeforePaydayCount === 1 ? "bill" : "bills"} before payday, ${money(verdict.billsBeforePaydayCents, currency)}`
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
            color: financeSetupPrimary,
            backgroundColor: `${financeSetupAccent}66`,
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
          {verdict.state === "estimate"
            ? `About ${money(Math.max(verdict.amountCents, 0), currency)} left until ${formatLocalDate(verdict.untilDate)}`
            : "Can’t tell yet"}
        </Text>
        <Text style={{ color: t.secondary, fontSize: 16, lineHeight: 22 }}>
          {verdict.state === "estimate"
            ? verdict.amountCents < 0
              ? `Bills before payday are ${money(-verdict.amountCents, currency)} more than your checking balance.`
              : `${counted.length ? "Your spending balance" : "Your checking balance"}, ${money(verdict.balanceCents, currency)}, less bills due before payday.`
            : reasons[verdict.reason]}
        </Text>
      </View>
      <View style={{ gap: spacing.sm }}>
        <Text style={{ color: t.ink, fontSize: 17, fontWeight: "600" }}>What nohmi found</Text>
        {found.map((line) => (
          <View key={line} style={{ flexDirection: "row", gap: spacing.sm, alignItems: "center" }}>
            <Icon name="check" size={18} color={financeSetupPrimary} />
            <Text style={{ flex: 1, color: t.ink, fontSize: 16, lineHeight: 22 }}>{line}</Text>
          </View>
        ))}
      </View>
      {verdict.state === "estimate" && verdict.cardBalancesExcluded && (
        <Hint>
          Card balances aren’t subtracted; their payments show up as bills when nohmi finds them.
        </Hint>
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
  decision,
  change,
}: {
  row: FinanceSetupPay;
  currency: string | null;
  decision: Decision;
  change: (next: Decision) => void;
}) {
  const t = useTheme();
  const [fixing, setFixing] = useState(false);
  const amount = decision.amountCents ?? row.amountCents;
  const date = decision.nextDate ?? row.nextDate;
  return (
    <View style={[card(t), { gap: spacing.md }]}>
      <View style={{ gap: 4 }}>
        <Text style={{ color: t.ink, fontSize: 18, fontWeight: "600" }}>{row.name}</Text>
        <Text style={{ color: t.secondary, fontSize: 15 }}>
          {`${money(amount, currency)} ${cadenceCopy[row.cadence]} · ${row.steady ? "Steady" : "Irregular"}`}
        </Text>
        <Text style={{ color: t.secondary, fontSize: 15 }}>
          {date ? `Next payday ${formatLocalDate(date)}` : "Next payday: can’t tell yet"}
        </Text>
      </View>
      <YesNo
        yes="Yes, my pay"
        no="Not pay"
        value={decision.keep}
        change={(keep) => change(keep ? { ...decision, keep } : { keep })}
      />
      {decision.keep &&
        (fixing ? (
          <Fixes
            amountLabel="Amount"
            dateLabel="Next payday"
            amount={amount}
            date={date}
            change={(fix) => change({ ...decision, ...fix })}
          />
        ) : (
          <TextButton label="Fix amount or day" onPress={() => setFixing(true)} />
        ))}
    </View>
  );
}

function BillRow({
  row,
  currency,
  decision,
  change,
}: {
  row: FinanceSetupBill;
  currency: string | null;
  decision: Decision;
  change: (next: Decision) => void;
}) {
  const t = useTheme();
  const [fixing, setFixing] = useState(false);
  const amount = decision.amountCents ?? row.amountCents;
  const date = decision.nextDate ?? row.nextDate;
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
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={`Fix ${row.name}`}
          disabled={!decision.keep}
          onPress={() => setFixing(!fixing)}
          style={{
            flex: 1,
            minHeight: 44,
            justifyContent: "center",
            opacity: decision.keep ? 1 : 0.5,
          }}
        >
          <Text style={{ color: t.ink, fontSize: 16, fontWeight: "600" }}>{row.name}</Text>
          <Text style={{ color: t.secondary, fontSize: 14 }}>
            {`${money(amount, currency)} ${cadenceCopy[row.cadence]}${date ? ` · next ${formatLocalDate(date)}` : ""}`}
          </Text>
        </Pressable>
      </View>
      {fixing && decision.keep && (
        <Fixes
          amountLabel="Amount"
          dateLabel="Next due"
          amount={amount}
          date={date}
          change={(fix) => change({ ...decision, ...fix })}
        />
      )}
    </View>
  );
}

function OwnershipCard({ account }: { account: FinanceAccount }) {
  const { api, owner } = useFinance();
  const client = useQueryClient();
  const t = useTheme();
  const [busy, setBusy] = useState(false);
  async function mine() {
    setBusy(true);
    const id = toast.loading("Saving account owner…");
    try {
      await api.updateFinanceAccount(account.id, {
        ownershipType: "individual",
        ownershipShare: 1,
        idempotencyKey: randomUUID(),
      });
      toast.success(`${account.name} is yours`, { id });
      void client.invalidateQueries({ queryKey: ["finances", owner] });
    } catch (error) {
      toast.error(
        confirmedRejection(error)
          ? `Not saved.${rejectionReason(error)}`
          : "Couldn’t confirm this was saved. Check the account before trying again.",
        { id },
      );
    } finally {
      setBusy(false);
    }
  }
  return (
    <View style={[card(t), { gap: spacing.md, opacity: busy ? 0.6 : 1 }]}>
      <View>
        <Text style={{ color: t.ink, fontSize: 17, fontWeight: "600" }}>{account.name}</Text>
        <Text style={{ color: t.secondary, fontSize: 15 }}>{account.institution}</Text>
      </View>
      <View style={{ flexDirection: "row", gap: spacing.sm }}>
        <Choice
          label="Yes, mine"
          role="button"
          selected={false}
          onPress={() => void mine()}
          disabled={busy}
        />
        <Choice
          label="Shared"
          role="button"
          selected={false}
          onPress={() => router.push({ pathname: "/finance-account", params: { id: account.id } })}
          disabled={busy}
        />
      </View>
    </View>
  );
}

function Fixes({
  amountLabel,
  dateLabel,
  amount,
  date,
  change,
}: {
  amountLabel: string;
  dateLabel: string;
  amount: number;
  date: string | null;
  change: (fix: { amountCents?: number; nextDate?: string }) => void;
}) {
  const t = useTheme();
  const [amountText, setAmountText] = useState((amount / 100).toFixed(2));
  const [dateText, setDateText] = useState(date ?? "");
  const validDate = (value: string) =>
    /^\d{4}-\d{2}-\d{2}$/.test(value) && !Number.isNaN(Date.parse(`${value}T00:00:00Z`));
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
        onChangeText={(value) => {
          setAmountText(value);
          const cents = amountCents(value);
          if (cents !== null && cents > 0) change({ amountCents: cents });
        }}
        style={input}
      />
      {date !== null && (
        <>
          <Text style={{ color: t.secondary, fontSize: 14 }}>{`${dateLabel} (YYYY-MM-DD)`}</Text>
          <TextInput
            accessibilityLabel={dateLabel}
            value={dateText}
            autoCapitalize="none"
            onChangeText={(value) => {
              setDateText(value);
              if (validDate(value)) change({ nextDate: value });
            }}
            style={input}
          />
        </>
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
  change,
  fixable,
}: {
  title: string;
  detail: string;
  cents: number | null;
  currency: string | null;
  suffix: string;
  change: (value: number | null) => void;
  fixable: boolean;
}) {
  const t = useTheme();
  const [editing, setEditing] = useState(false);
  const [text, setText] = useState(cents === null ? "" : (cents / 100).toFixed(2));
  return (
    <View style={{ gap: spacing.sm }}>
      <Line
        title={title}
        detail={detail}
        value={cents === null ? "Can’t tell yet" : `${money(cents, currency)}${suffix}`}
        {...(fixable ? { onPress: () => setEditing(!editing) } : {})}
      />
      {editing && (
        <TextInput
          accessibilityLabel={title}
          value={text}
          keyboardType="decimal-pad"
          onChangeText={(value) => {
            setText(value);
            const parsed = amountCents(value);
            if (parsed !== null) change(parsed);
          }}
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
    </View>
  );
}

/* ---------- small pieces ---------- */

type PageProps = {
  step: number;
  title: string;
  back: () => void;
  backLabel: string;
  secondary: () => void;
  secondaryLabel: string;
  next: () => void;
  nextLabel: string;
  disabled?: boolean;
  children: ReactNode;
};
function Page({ children, ...props }: PageProps) {
  return (
    <SetupAvatarMotion>
      <GuidedSetupPage
        {...props}
        accent={financeSetupAccent}
        primaryColor={financeSetupPrimary}
        hideHeader
      >
        <View style={{ gap: spacing.lg }}>{children}</View>
      </GuidedSetupPage>
    </SetupAvatarMotion>
  );
}
function Lead({ children }: { children: ReactNode }) {
  const t = useTheme();
  return (
    <Text style={{ color: t.ink, fontSize: 22, fontWeight: "700", letterSpacing: -0.4 }}>
      {children}
    </Text>
  );
}
function Hint({ children }: { children: ReactNode }) {
  const t = useTheme();
  return <Text style={{ color: t.secondary, fontSize: 15, lineHeight: 21 }}>{children}</Text>;
}
function Stack({ children }: { children: ReactNode }) {
  const t = useTheme();
  return <View style={[card(t), { gap: spacing.md }]}>{children}</View>;
}
function Line({
  title,
  detail,
  value,
  onPress,
}: {
  title: string;
  detail: string;
  value: string;
  onPress?: () => void;
}) {
  const t = useTheme();
  const body = (
    <View style={{ flexDirection: "row", alignItems: "center", gap: spacing.md, minHeight: 44 }}>
      <View style={{ flex: 1 }}>
        <Text style={{ color: t.ink, fontSize: 16, fontWeight: "600" }}>{title}</Text>
        <Text style={{ color: t.secondary, fontSize: 14, lineHeight: 19 }}>{detail}</Text>
      </View>
      <Text
        style={{ color: onPress ? financeSetupPrimary : t.ink, fontSize: 16, fontWeight: "600" }}
      >
        {value}
      </Text>
    </View>
  );
  return onPress ? (
    <Pressable accessibilityRole="button" accessibilityHint="Fix this amount" onPress={onPress}>
      {body}
    </Pressable>
  ) : (
    body
  );
}
function YesNo({
  yes,
  no,
  value,
  change,
}: {
  yes: string;
  no: string;
  value: boolean;
  change: (value: boolean) => void;
}) {
  return (
    <View style={{ flexDirection: "row", gap: spacing.sm }}>
      <Choice label={yes} selected={value} onPress={() => change(true)} />
      <Choice label={no} selected={!value} onPress={() => change(false)} />
    </View>
  );
}
function Choice({
  label,
  selected,
  onPress,
  disabled = false,
  role = "radio",
}: {
  label: string;
  selected: boolean;
  onPress: () => void;
  disabled?: boolean;
  role?: "radio" | "button";
}) {
  const t = useTheme();
  return (
    <Pressable
      accessibilityRole={role}
      accessibilityState={{ selected, disabled }}
      disabled={disabled}
      onPress={onPress}
      style={{
        flex: 1,
        minHeight: 44,
        borderRadius: 22,
        alignItems: "center",
        justifyContent: "center",
        borderWidth: 1.5,
        borderColor: selected ? financeSetupPrimary : t.line,
        backgroundColor: selected ? `${financeSetupAccent}55` : "transparent",
      }}
    >
      <Text
        style={{ color: selected ? financeSetupPrimary : t.ink, fontSize: 15, fontWeight: "600" }}
      >
        {label}
      </Text>
    </Pressable>
  );
}
function TextButton({ label, onPress }: { label: string; onPress: () => void }) {
  return (
    <Pressable
      accessibilityRole="button"
      onPress={onPress}
      style={{ minHeight: 44, justifyContent: "center", alignSelf: "flex-start" }}
    >
      <Text style={{ color: financeSetupPrimary, fontSize: 15, fontWeight: "600" }}>{label}</Text>
    </Pressable>
  );
}
const card = (t: ReturnType<typeof useTheme>) => ({
  backgroundColor: t.surface,
  borderRadius: 20,
  padding: spacing.lg,
});
