import { isConflict } from "@personal-os/api-client";
import type { FinanceGoal } from "@personal-os/domain";
import { randomUUID } from "expo-crypto";
import { router, Stack, useLocalSearchParams } from "expo-router";
import { useRef, useState } from "react";
import { View } from "react-native";
import { actionToast, dismissToast } from "../../components/action-toast";
import { editorDismissOptions } from "../../components/editor-header";
import { EnumChoice } from "../../components/forms/enum-choice";
import {
  Field,
  FormBody,
  Section,
  SectionFootnote,
  SectionNote,
  TitleField,
} from "../../components/forms/form-rows";
import { FormSave, FormSaveSpace } from "../../components/forms/form-save";
import { MoreOptions } from "../../components/forms/more-options";
import { useDirtyDismiss } from "../../components/forms/use-dirty-dismiss";
import { useUnsavedWarning } from "../../components/forms/use-unsaved-warning";
import { SettingsAccentProvider } from "../../components/settings-accent";
import { useMounted } from "../../lib/use-mounted";
import { useRecordLook } from "../appearance/data";
import { LookButton } from "../appearance/look-editor";
import { DateField } from "../tasks/date-field";
import { useCurrentSession } from "./current-session";
import { useFinance, useFinanceRead, useRefreshFinanceGoals } from "./data";
import { confirmChoice } from "./goal-confirm";
import { goalPriorities, isCalendarDate, parseTarget } from "./goal-progress";
import { confirmedRejection } from "./mutations";
import { Copy, FinanceScreen, ReadState } from "./ui";

function GoalForm({ record, known }: { record: FinanceGoal | null; known: string[] }) {
  const { api, timezone } = useFinance();
  const refresh = useRefreshFinanceGoals();
  // Keep the reviewed version with the draft; background refresh never overwrites edits.
  const [snapshot] = useState(record);
  const [knownIds] = useState(known);
  const [name, setName] = useState(snapshot?.name ?? "");
  const [target, setTarget] = useState(snapshot ? String(snapshot.targetAmount) : "");
  const [deadline, setDeadline] = useState(snapshot?.deadline ?? null);
  const [priority, setPriority] = useState<FinanceGoal["priority"]>(snapshot?.priority ?? "medium");
  const look = useRecordLook("finance_goal", snapshot?.id);
  const [edited, setEdited] = useState(false);
  const [pending, setPending] = useState(false);
  const permitDismiss = useDirtyDismiss(edited, pending);
  useUnsavedWarning(edited || pending);
  const leave = () => {
    permitDismiss();
    router.back();
  };
  const lock = useRef(false);
  const attempt = useRef<{ payload: string; key: string } | null>(null);
  // A create whose outcome is unknown: the payload it was sent with and the name to look for.
  const unconfirmed = useRef<{ payload: string; name: string } | null>(null);
  const active = useMounted();
  const current = useCurrentSession();
  const edit = <T,>(set: (value: T) => void) => {
    return (value: T) => {
      set(value);
      setEdited(true);
    };
  };
  const amount = parseTarget(target);
  const invalidTarget = !!target.trim() && amount === undefined;
  const invalidDeadline = !!deadline && !isCalendarDate(deadline);
  const invalid = !name.trim() || amount === undefined || invalidDeadline;
  const close = () =>
    edited
      ? confirmChoice({
          title: "Discard changes?",
          message: "Unsaved edits will be lost.",
          cancel: "Keep editing",
          accept: "Discard",
          destructive: true,
          onAccept: leave,
        })
      : leave();
  /** Reports a write the server answered; returns whether it was applied. */
  const applied = (
    result: { outcome: string; communication: { headline: string } },
    id: string | number,
  ) => {
    if (result.outcome === "completed") return true;
    if (result.outcome === "failed") actionToast(result.communication.headline).error({ id });
    else actionToast(result.communication.headline).info({ id });
    void refresh();
    return false;
  };

  async function create(targetAmount: number, id: string | number) {
    const input = { deadline, name: name.trim(), priority, targetAmount };
    const payload = JSON.stringify(input);
    const earlier = unconfirmed.current;
    if (earlier && earlier.payload !== payload) {
      // The same draft is retried under its key, which the server answers once. A corrected
      // draft is a different write: look for the earlier attempt before adding a second goal.
      let recorded: boolean;
      try {
        recorded = (await api.listFinanceGoals()).data.some(
          (goal) => !knownIds.includes(goal.id) && goal.name === earlier.name,
        );
      } catch {
        if (current())
          actionToast("Couldn’t check whether the goal was added. Try again shortly.").error({
            id,
          });
        else dismissToast(id);
        return;
      }
      if (!current()) return void dismissToast(id);
      if (recorded) {
        await refresh();
        if (!current()) return void dismissToast(id);
        actionToast(
          `Your earlier attempt already added “${earlier.name}”. Open that goal to change it.`,
        ).info({ id });
        leave();
        return;
      }
      unconfirmed.current = null;
    }
    if (attempt.current?.payload !== payload) attempt.current = { payload, key: randomUUID() };
    try {
      const result = await api.manageFinanceGoal({
        operation: "create",
        ...input,
        idempotencyKey: attempt.current.key,
      });
      if (!current()) return void dismissToast(id);
      attempt.current = null;
      unconfirmed.current = null;
      if (!applied(result, id)) return;
      if (result.data) await look.saveFor(result.data.id);
    } catch (error) {
      if (!current()) return void dismissToast(id);
      const rejected = confirmedRejection(error, earlier?.payload === payload);
      if (rejected) attempt.current = null;
      unconfirmed.current = rejected ? null : { payload, name: input.name };
      actionToast(
        rejected
          ? "Couldn’t add this goal. Your draft is still here."
          : "Couldn’t confirm the goal was added. Your draft is still here; saving again won’t add it twice.",
      ).error({ id });
      return;
    }
    await refresh();
    if (!current()) return void dismissToast(id);
    actionToast("Goal added").success({ id });
    leave();
  }

  async function update(goal: FinanceGoal, targetAmount: number, id: string | number) {
    const changes = {
      ...(name.trim() !== goal.name ? { name: name.trim() } : {}),
      ...(targetAmount !== goal.targetAmount ? { targetAmount } : {}),
      ...(deadline !== goal.deadline ? { deadline } : {}),
      ...(priority !== goal.priority ? { priority } : {}),
    };
    if (!Object.keys(changes).length) {
      actionToast("No changes to save").info({ id });
      leave();
      return;
    }
    const input = { goalId: goal.id, expectedVersion: goal.version, changes };
    const payload = JSON.stringify(input);
    const previous = attempt.current;
    const retrying = previous?.payload === payload;
    const request = retrying ? previous : { payload, key: randomUUID() };
    attempt.current = request;
    try {
      const result = await api.manageFinanceGoal({
        operation: "update",
        ...input,
        idempotencyKey: request.key,
      });
      if (!current()) return void dismissToast(id);
      attempt.current = null;
      if (!applied(result, id)) return;
      await refresh();
      if (!current()) return void dismissToast(id);
      actionToast("Goal updated").success({ id });
      leave();
    } catch (error) {
      if (!current()) return void dismissToast(id);
      const rejected = confirmedRejection(error, retrying);
      if (rejected) attempt.current = null;
      actionToast(
        !retrying && isConflict(error)
          ? "This goal changed elsewhere. Close and reopen it to review the latest version; your draft is still here."
          : rejected
            ? "Couldn’t save this goal. Your draft is still here."
            : "Couldn’t confirm the save. Your draft is still here. Check the goal before retrying.",
      ).error({ id });
      // Rejected or unknown, the cached goal may be stale: reopening must show the latest.
      void refresh();
    }
  }

  async function save() {
    if (lock.current || !edited || invalid || amount === undefined) return;
    lock.current = true;
    setPending(true);
    const id = actionToast(snapshot ? "Saving goal…" : "Adding goal…").loading();
    try {
      await (snapshot ? update(snapshot, amount, id) : create(amount, id));
    } finally {
      lock.current = false;
      if (active.current) setPending(false);
    }
  }

  return (
    <View style={{ flex: 1 }}>
      <Stack.Screen
        options={{
          title: snapshot ? "Goal" : "New goal",
          gestureEnabled: false,
          headerBackVisible: false,
          ...editorDismissOptions({
            label: edited ? "Cancel" : "Close",
            onPress: close,
            disabled: pending,
          }),
        }}
      />
      <SettingsAccentProvider workspace="finances">
        <FormBody>
          <Section title={snapshot ? undefined : "What are you saving for?"}>
            <TitleField
              label="Name"
              leading={
                <LookButton
                  record={look}
                  name={name}
                  fallback="target"
                  describe="Three months of expenses."
                  disabled={pending}
                />
              }
              placeholder="Emergency fund"
              value={name}
              onChangeText={edit(setName)}
              editable={!pending}
              maxLength={240}
              autoFocus={!snapshot}
            />
          </Section>
          <Section>
            <Field
              label="Target"
              placeholder="5,000"
              keyboardType="decimal-pad"
              value={target}
              onChangeText={edit(setTarget)}
              editable={!pending}
            />
            {invalidTarget && (
              <SectionNote warning>
                Enter an amount such as 5000.00, up to 21,474,836.47.
              </SectionNote>
            )}
            <DateField
              label="Deadline"
              dateOnly
              value={deadline}
              onChange={(value) => {
                if (!lock.current) edit(setDeadline)(value ? value.slice(0, 10) : null);
              }}
            />
            {invalidDeadline && (
              <SectionNote warning>Enter the deadline as a date such as 2028-03-01.</SectionNote>
            )}
          </Section>
          <MoreOptions open={priority !== "medium"}>
            <Section>
              <EnumChoice
                label="Priority"
                value={priority}
                disabled={pending}
                options={goalPriorities}
                onChange={(value) => edit(setPriority)(value as FinanceGoal["priority"])}
              />
            </Section>
          </MoreOptions>
          <SectionFootnote>
            {timezone ? "" : "Set your account timezone in Settings to choose a deadline. "}
            {snapshot
              ? "Your confirmed progress stays as it is."
              : "Progress is confirmed separately once the goal exists."}
          </SectionFootnote>
        </FormBody>
      </SettingsAccentProvider>
      <FormSaveSpace />
      <FormSave
        label={snapshot ? "Save changes" : "Add goal"}
        workspace="finances"
        disabled={!edited || pending || invalid}
        onPress={() => void save()}
      />
    </View>
  );
}

/** Adds a goal, or edits the name, target, deadline and priority of the goal named by `id`. */
export function FinanceGoalEditor() {
  const { id } = useLocalSearchParams<{ id?: string }>();
  const query = useFinanceRead(["goals"], (api) => api.listFinanceGoals());
  const record = id
    ? query.data?.data.find((item) => item.id === id && item.status !== "removed")
    : null;
  return (
    <ReadState query={query}>
      {record === undefined ? (
        <FinanceScreen title="Goal">
          <Copy secondary>This goal is unavailable.</Copy>
        </FinanceScreen>
      ) : (
        <GoalForm
          key={id ?? "new"}
          record={record}
          known={query.data?.data.map((item) => item.id) ?? []}
        />
      )}
    </ReadState>
  );
}
