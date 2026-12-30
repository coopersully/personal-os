import type { FinanceGoal } from "@personal-os/domain";
import { useState } from "react";
import { Text, View } from "react-native";
import { useDirtyDismiss } from "../../components/forms/use-dirty-dismiss";
import { leaveTo } from "../../navigation/leave-to";
import { useTheme, withAlpha } from "../../theme";
import { useRecordLook } from "../appearance/data";
import { LookRow } from "../appearance/look-editor";
import { useAuth } from "../auth/context";
import { confirmedProgress } from "../finances/goal-progress";
import { GoalConflict } from "../goals/conflict";
import { BigInput, CreatePage, FieldLabel, MoreLine, SurfaceInput } from "./create-page";
import { ChoiceRow, DateRow, InputRow } from "./create-rows";
import { useTaskApi } from "./data";
import { useGoalActions, useGoalEditor, useMoneyGoals, useToday } from "./goal-data";
import {
  draftMeasure,
  type GoalDraft,
  goalDraft,
  goalPace,
  goalReady,
  horizonOptions,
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
  const editor = useGoalEditor();
  const [connection, setConnection] = useState<{ goalId: string; fundId: string; name: string }>();
  const [test, setTest] = useState<Test>("amount");
  const [draft, setDraft] = useState<GoalDraft>(goalDraft);
  const [source, setSource] = useState("");
  const [more, setMore] = useState(false);
  const change = (patch: Partial<GoalDraft>) => setDraft((now) => ({ ...now, ...patch }));
  const dirty = !!source || look.drafted || JSON.stringify(draft) !== JSON.stringify(goalDraft());
  const leave = useDirtyDismiss(dirty && !connection, action.pending);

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
  const close = () => {
    leave();
    leaveTo("/tasks/goals");
  };
  const link = (goalId: string, fundId: string) =>
    api.linkGoal(goalId, { kind: "finance_goal", targetId: fundId });

  // Once creation is confirmed, only the selected connection can still need a retry.
  if (connection)
    return (
      <CreatePage
        title="Goal saved"
        onClose={close}
        action={{
          label: "Retry connection",
          disabled: action.pending,
          onPress: () =>
            void action.run("Connecting…", () => link(connection.goalId, connection.fundId), close),
        }}
      >
        <Text style={{ color: t.ink, fontSize: 17 }}>
          {`Couldn’t confirm the connection to ${connection.name}. You can retry here or close and check the goal later.`}
        </Text>
      </CreatePage>
    );

  const save = () =>
    void action.run(
      "Saving…",
      async () => {
        const goal = await editor.save(values);
        await look.saveFor(goal.id);
        if (fund) {
          try {
            await link(goal.id, fund.id);
          } catch {
            return { goalId: goal.id, fundId: fund.id, name: fund.name };
          }
        }
      },
      (missing) => (missing ? setConnection(missing) : close()),
      undefined,
      () => ({ message: "Goal set" }),
    );
  return (
    <CreatePage
      title={editor.opened ? "Goal" : "New goal"}
      onClose={() => leaveTo("/tasks/goals")}
      action={{
        label: editor.opened ? "Save changes" : "Set goal",
        disabled: !ready || action.pending || !!editor.latest,
        onPress: save,
      }}
    >
      {editor.latest && (
        <GoalConflict
          latest={editor.latest}
          review={(record, keep) => {
            const next = editor.review(record, keep, values);
            const method = next.measured
              ? next.unit === "$"
                ? "amount"
                : "count"
              : next.targetDate
                ? "date"
                : "none";
            setTest(method);
            if (method !== "amount") setSource("");
            setDraft(next);
          }}
        />
      )}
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
