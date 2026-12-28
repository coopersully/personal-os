import type { FinanceGoal } from "@personal-os/domain";
import { randomUUID } from "expo-crypto";
import { useState } from "react";
import { Text, View } from "react-native";
import { useDirtyDismiss } from "../../components/forms/use-dirty-dismiss";
import { leaveTo } from "../../navigation/leave-to";
import { useTheme, withAlpha } from "../../theme";
import { useRecordLook } from "../appearance/data";
import { LookRow } from "../appearance/look-editor";
import { useAuth } from "../auth/context";
import { confirmedProgress } from "../finances/goal-progress";
import { BigInput, CreatePage, FieldLabel, MoreLine, SurfaceInput } from "./create-page";
import { ChoiceRow, DateRow, InputRow } from "./create-rows";
import { useTaskApi } from "./data";
import { useGoalActions, useMoneyGoals, useToday } from "./goal-data";
import {
  draftMeasure,
  type GoalDraft,
  goalDraft,
  goalPace,
  goalReady,
  horizonOptions,
  newGoal,
  priorityOptions,
} from "./goal-logic";
import { chipWrap, PageChip, RowGroup } from "./page-parts";

const goalColor = "#a06a00";
const tests = [
  { value: "amount", label: "An amount" },
  { value: "count", label: "A count" },
  { value: "date", label: "A date" },
  { value: "none", label: "I’ll just know" },
] as const;
type Test = (typeof tests)[number]["value"];

/** A new goal on iPhone: what you want, and how you will know. */
export function NewGoal() {
  const t = useTheme();
  const api = useTaskApi();
  const action = useGoalActions();
  const today = useToday();
  const owner = useAuth().state.user?.id;
  const money = useMoneyGoals();
  const look = useRecordLook("goal", undefined);
  const [id] = useState(randomUUID);
  const [test, setTest] = useState<Test>("amount");
  const [draft, setDraft] = useState<GoalDraft>(goalDraft);
  const [source, setSource] = useState("");
  const [more, setMore] = useState(false);
  const change = (patch: Partial<GoalDraft>) => setDraft((now) => ({ ...now, ...patch }));
  const dirty = !!source || look.drafted || JSON.stringify(draft) !== JSON.stringify(goalDraft());
  const leave = useDirtyDismiss(dirty, action.pending);

  const measured = test === "amount" || test === "count";
  const funds =
    test === "amount" ? (money.data ?? []).filter((goal) => goal.status !== "completed") : [];
  const fund = funds.find((goal) => goal.id === source);
  /** Only an amount someone confirmed counts as money the person has. */
  const saved = (goal: FinanceGoal | undefined) =>
    goal && confirmedProgress(goal, owner, today)?.amount;
  const have = saved(fund);
  const values: GoalDraft = {
    ...draft,
    measured,
    unit: test === "amount" ? "$" : draft.unit,
    current: draft.current || (have === undefined ? "" : String(have)),
    targetDate: test === "none" ? null : draft.targetDate,
  };
  const measure = draftMeasure(values);
  const pace = measure && values.targetDate ? goalPace(measure, values.targetDate, today) : null;
  const ready = goalReady(values) && (test !== "date" || !!draft.targetDate);
  const choose = (next: Test) => {
    setTest(next);
    setSource("");
  };
  const save = () =>
    void action.run(
      "Saving…",
      async () => {
        const goal = await api.createGoal(newGoal(id, values));
        await look.saveFor(goal.id, {});
        // The goal has a fixed id, so trying again connects it instead of making another.
        return fund ? api.linkGoal(goal.id, { kind: "finance_goal", targetId: fund.id }) : goal;
      },
      () => {
        leave();
        leaveTo("/tasks/goals");
      },
      undefined,
      () => ({ message: "Goal set" }),
    );
  return (
    <CreatePage
      title="New goal"
      onClose={() => leaveTo("/tasks/goals")}
      action={{ label: "Set goal", disabled: !ready || action.pending, onPress: save }}
    >
      <View style={{ gap: 10 }}>
        <FieldLabel label="What do you want?" />
        <View style={{ flexDirection: "row" }}>
          <BigInput
            label="Goal"
            placeholder="A car by December"
            value={draft.title}
            onChangeText={(title) => change({ title })}
            maxLength={240}
          />
        </View>
      </View>
      <View style={{ gap: 10 }}>
        <FieldLabel label="How will you know?" />
        <View style={chipWrap}>
          {tests.map(({ value, label }) => (
            <PageChip key={value} label={label} on={test === value} onPress={() => choose(value)} />
          ))}
        </View>
      </View>
      {test !== "none" && (
        <RowGroup>
          {measured && (
            <InputRow
              label="Reach"
              icon="flag"
              color={goalColor}
              before={test === "amount" ? "$" : undefined}
              placeholder={test === "amount" ? "$10,000" : "12"}
              keyboardType="decimal-pad"
              value={draft.target}
              onChangeText={(target) => change({ target })}
            />
          )}
          {test === "count" && (
            <InputRow
              label="Of what"
              icon="views"
              color="#007f3d"
              placeholder="books"
              value={draft.unit}
              onChangeText={(unit) => change({ unit })}
              maxLength={40}
            />
          )}
          {funds.length > 0 && (
            <ChoiceRow
              label="Counts from"
              icon="shield"
              color="#007f3d"
              value={source}
              options={[
                { value: "", label: "What I enter" },
                ...funds.map((goal) => ({ value: goal.id, label: goal.name })),
              ]}
              onChange={setSource}
            />
          )}
          <DateRow
            label="By"
            icon="calendar"
            value={draft.targetDate}
            today={today}
            onChange={(targetDate) => change({ targetDate })}
          />
        </RowGroup>
      )}
      {pace && (
        <View
          style={{
            paddingHorizontal: 16,
            paddingVertical: 14,
            borderRadius: 20,
            borderCurve: "continuous",
            backgroundColor: withAlpha(goalColor, t.dark ? 0.28 : 0.16),
          }}
        >
          <Text style={{ color: t.ink, fontSize: 16, lineHeight: 21 }}>
            {`${pace.have} That’s `}
            <Text style={{ fontWeight: "700" }}>{pace.rate}</Text>
            {" to make it."}
          </Text>
        </View>
      )}
      {!more && <MoreLine onPress={() => setMore(true)} />}
      {more && (
        <>
          <SurfaceInput
            label="Why it matters"
            placeholder="Weekends out of the city"
            value={draft.description}
            onChangeText={(description) => change({ description })}
            maxLength={10000}
          />
          <RowGroup>
            <LookRow record={look} name={draft.title} fallback="target" disabled={action.pending} />
            {measured && (
              <InputRow
                label="Started at"
                icon="flag"
                placeholder="0"
                keyboardType="numbers-and-punctuation"
                value={draft.baseline}
                onChangeText={(baseline) => change({ baseline })}
              />
            )}
            {measured && (
              <InputRow
                label="Now"
                icon="target"
                placeholder={have === undefined ? draft.baseline || "0" : String(have)}
                keyboardType="numbers-and-punctuation"
                value={draft.current}
                onChangeText={(current) => change({ current })}
              />
            )}
            <ChoiceRow
              label="Timeframe"
              icon="calendar"
              value={draft.horizon}
              options={horizonOptions}
              onChange={(horizon) => change({ horizon })}
            />
            <ChoiceRow
              label="Priority"
              icon="star"
              value={draft.priority}
              options={priorityOptions}
              onChange={(value) => change({ priority: value as GoalDraft["priority"] })}
            />
          </RowGroup>
        </>
      )}
    </CreatePage>
  );
}
