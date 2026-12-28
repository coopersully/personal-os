import {
  type FinanceOnboardingDisposition,
  type FinanceOnboardingSnapshot,
  type FinanceProfileVersion,
  financialProfileChangesSchema,
} from "@personal-os/domain";
import { useQueryClient } from "@tanstack/react-query";
import { randomUUID } from "expo-crypto";
import { router } from "expo-router";
import { useRef, useState } from "react";
import { useDirtyDismiss } from "../../components/forms/use-dirty-dismiss";
import { useSettingsAction } from "../settings/data";
import {
  draftFor,
  FinancialCollections,
  NullableNumber,
  requireCompletedFinanceResult,
} from "../settings/finance-settings";
import { Action, Choice, confirm, Field, Group, State } from "../tasks/ui";
import { useFinance, useFinanceRead } from "./data";
import { leaveFinanceSetup } from "./setup-navigation";
import { Hint, Lead, Page } from "./setup-pieces";

type Props = {
  question: FinanceOnboardingSnapshot["questions"][number];
  step: number;
  back: () => void;
  next: (value: FinanceOnboardingDisposition) => void;
};
const numberFields: Partial<
  Record<string, "householdSize" | "expectedMonthlyTakeHome" | "liquidReserves">
> = {
  "profile:household_size": "householdSize",
  "profile:monthly_take_home": "expectedMonthlyTakeHome",
  "profile:liquid_reserves": "liquidReserves",
};
export const questionTitles: Record<string, string> = {
  "profile:location": "Location",
  "profile:household_size": "Household size",
  "profile:monthly_take_home": "Monthly income",
  "profile:liquid_reserves": "Cash reserves",
  "profile:income_stability": "Income stability",
  "profile:debts": "Debts",
  "planning:obligations": "Bills",
  "profile:goals": "Financial goals",
};
/** What each question means and why nohmi asks, in plain words under the question. */
export const questionHelp: Record<string, string> = {
  "profile:location": "City and state are enough. nohmi uses it for taxes and local prices.",
  "profile:household_size":
    "Everyone whose food, housing or bills you pay for, you included. It helps nohmi judge whether your spending is normal.",
  "profile:monthly_take_home":
    "What reaches your bank in a normal month, after tax. nohmi checks your budget against it.",
  "profile:liquid_reserves":
    "Savings you could use today if something went wrong. Leave out checking, retirement and investments.",
  "profile:income_stability":
    "Stable means about the same every payday. Variable means it changes, like tips or freelance work. Seasonal means some months pay much more than others.",
  "profile:debts":
    "A debt is money you owe over time, like a student loan, a car loan or a card balance you don’t pay in full. The minimum is the least you must pay each month. nohmi keeps that money aside. Leave out cards you pay in full, because their purchases already count as spending.",
  "planning:obligations":
    "A bill is something you’re charged for on a schedule, like rent, your phone, insurance or a subscription. Add any that never show up in your connected accounts.",
  "profile:goals":
    "A goal is something you’re setting money aside for, like an emergency fund or a trip. nohmi saves room for it in your budget.",
};
export function SetupQuestion(props: Props) {
  const profile = useFinanceRead(
    ["setup-answer-profile"],
    async (api) => requireCompletedFinanceResult(await api.getFinancialProfile()),
    props.question.questionId !== "profile:goals",
  );
  if (props.question.questionId === "profile:goals") return <GoalQuestion {...props} />;
  if (profile.data === undefined)
    return (
      <Page
        title={questionTitles[props.question.questionId] ?? "Question"}
        step={props.step}
        back={props.back}
        backLabel="Back"
        secondary={leaveFinanceSetup}
        secondaryLabel="Finish later"
        next={() => void profile.refetch()}
        nextLabel="Retry"
        disabled={profile.isPending}
      >
        <State loading={profile.isPending} empty="Couldn’t load your answer." />
      </Page>
    );
  return <ProfileQuestion {...props} initial={profile.data} />;
}

function GoalQuestion({ question, step, back, next }: Props) {
  const goals = useFinanceRead(["goals"], (api) => api.listFinanceGoals());
  const active =
    goals.data?.outcome === "completed"
      ? goals.data.data.filter((goal) => goal.status !== "removed")
      : [];
  return (
    <Page
      title="Financial goals"
      step={step}
      back={back}
      backLabel="Back"
      secondary={leaveFinanceSetup}
      secondaryLabel="Finish later"
      next={() => next(active.length ? "answered" : "none")}
      nextLabel={active.length ? "Continue" : "No goals"}
      disabled={goals.data?.outcome !== "completed" || (!active.length && !question.allowsNone)}
    >
      <Lead>{question.label}</Lead>
      {questionHelp[question.questionId] && <Hint>{questionHelp[question.questionId]}</Hint>}
      {(goals.isError || (!!goals.data && goals.data.outcome !== "completed")) && (
        <Action label="Retry loading goals" onPress={() => void goals.refetch()} />
      )}
      <Group>
        {active.map((goal) => (
          <Action
            key={goal.id}
            label={goal.name}
            onPress={() => router.push({ pathname: "/finance-goal-edit", params: { id: goal.id } })}
          />
        ))}
        <Action
          label="Add goal"
          disabled={goals.data?.outcome !== "completed"}
          onPress={() => router.push("/finance-goal-edit")}
        />
      </Group>
      <Action label="Not sure yet" onPress={() => next("unknown")} />
    </Page>
  );
}

function ProfileQuestion({
  initial,
  question,
  step,
  back,
  next,
}: Props & { initial: FinanceProfileVersion | null }) {
  const [baseline] = useState(initial);
  const [draft, setDraft] = useState(() => draftFor(baseline));
  const [edited, setEdited] = useState(false);
  const action = useSettingsAction();
  const cache = useQueryClient();
  const { owner } = useFinance();
  const attempt = useRef({ payload: "", key: "" });
  const [recovery, setRecovery] = useState(false);
  useDirtyDismiss(edited, action.pending);
  const goBack = () => {
    if (action.pending) return;
    if (edited)
      confirm("Discard this answer?", "Your changes to this question will be lost.", back, true);
    else back();
  };
  const update = <K extends keyof typeof draft>(key: K, value: (typeof draft)[K]) => {
    setDraft((prev) => ({ ...prev, [key]: value }));
    setEdited(true);
  };
  const id = question.questionId;
  const key = numberFields[id];
  const debts = id === "profile:debts",
    bills = id === "planning:obligations";
  const changes = key
    ? { [key]: draft[key] }
    : debts
      ? { debts: draft.debts }
      : bills
        ? { planning: draft.planning }
        : id === "profile:location"
          ? { jurisdiction: draft.jurisdiction }
          : { incomeStability: draft.incomeStability };
  const cleared =
    edited &&
    ((debts && !draft.debts.length) || (bills && draft.planning?.obligations?.length === 0));
  const valid =
    financialProfileChangesSchema.safeParse(changes).success &&
    (key
      ? draft[key] !== null
      : debts
        ? cleared || draft.debts.length > 0
        : bills
          ? cleared || !!draft.planning?.obligations?.length
          : id === "profile:location"
            ? !!draft.jurisdiction?.trim()
            : id === "profile:income_stability" && draft.incomeStability !== "unknown");
  const skip = (value: "none" | "unknown") => {
    if (edited)
      confirm(
        "Discard this edit?",
        "The values you entered will be discarded.",
        () => next(value),
        true,
      );
    else next(value);
  };
  async function save() {
    if (!valid || action.pending || recovery) return;
    if (!edited) {
      next("answered");
      return;
    }
    const payload = JSON.stringify(changes);
    if (attempt.current.payload !== payload) attempt.current = { payload, key: randomUUID() };
    const result = await action.run(
      async (api) => {
        const accepted = requireCompletedFinanceResult(
          await api.updateFinancialProfile({
            changes: financialProfileChangesSchema.parse(changes),
            expectedVersion: baseline?.version ?? 0,
            idempotencyKey: attempt.current.key,
          }),
        );
        cache.setQueryData(["finances", owner, "setup-answer-profile"], accepted);
        void cache.invalidateQueries({ queryKey: ["settings"] });
        void cache.invalidateQueries({ queryKey: ["finances", owner] });
      },
      "Answer saved",
      "Saving answer…",
    );
    if (result.ok) {
      next(cleared ? "none" : "answered");
    } else setRecovery(true);
  }
  return (
    <Page
      title={questionTitles[id] ?? "Financial question"}
      step={step}
      back={goBack}
      backLabel="Back"
      secondary={leaveFinanceSetup}
      secondaryLabel="Finish later"
      next={() => void save()}
      nextLabel={edited ? "Save and continue" : "Continue"}
      disabled={!valid || action.pending || recovery}
    >
      <Lead>{question.label}</Lead>
      {questionHelp[question.questionId] && <Hint>{questionHelp[question.questionId]}</Hint>}
      {key && (
        <Group>
          <NullableNumber
            label={questionTitles[id] ?? "Amount"}
            value={draft[key]}
            currency={key !== "householdSize"}
            disabled={action.pending || recovery}
            onChange={(v) => update(key, v)}
          />
        </Group>
      )}
      {id === "profile:location" && (
        <Group>
          <Field
            label="Country and state or region"
            value={draft.jurisdiction ?? ""}
            editable={!action.pending && !recovery}
            onChangeText={(v) => update("jurisdiction", v)}
          />
        </Group>
      )}
      {id === "profile:income_stability" && (
        <Group>
          <Choice
            label="Income pattern"
            value={draft.incomeStability}
            disabled={action.pending || recovery}
            options={["stable", "variable", "seasonal", "unknown"].map((value) => ({
              value,
              label: value === "unknown" ? "Not sure" : value[0]?.toUpperCase() + value.slice(1),
            }))}
            onChange={(v) =>
              v === "unknown"
                ? skip("unknown")
                : update("incomeStability", v as typeof draft.incomeStability)
            }
          />
        </Group>
      )}
      {(debts || bills) && (
        <FinancialCollections
          only={debts ? "debts" : "obligations"}
          draft={draft}
          update={update}
          disabled={action.pending || recovery}
        />
      )}
      {recovery && (
        <Action
          label="Reload saved answer"
          onPress={() =>
            void action.run(async (api) => {
              const value = requireCompletedFinanceResult(await api.getFinancialProfile());
              cache.setQueryData(["finances", owner, "setup-answer-profile"], value);
              back();
            })
          }
        />
      )}
      {question.allowsNone &&
        !(debts ? baseline?.debts.length : baseline?.planning?.obligations?.length) && (
          <>
            <Action
              label={debts ? "I have no debts" : "I have no bills"}
              disabled={action.pending || recovery}
              onPress={() => skip("none")}
            />
            {/* The purchases on these cards are already spending, so there is nothing to set aside. */}
            {debts && !edited && (
              <Action
                label="I pay my cards in full and owe nothing else"
                disabled={action.pending || recovery}
                onPress={() => skip("none")}
              />
            )}
          </>
        )}
      <Action
        label="Not sure yet"
        disabled={action.pending || recovery}
        onPress={() => skip("unknown")}
      />
    </Page>
  );
}
