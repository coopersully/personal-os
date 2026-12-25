import { ApiClientError } from "@personal-os/api-client";
import type { CustomAutomation, CustomAutomationStep } from "@personal-os/domain";
import { randomUUID } from "expo-crypto";
import { Redirect, router, Stack, useLocalSearchParams } from "expo-router";
import { useState } from "react";
import { View } from "react-native";
import { Field } from "../../components/forms/form-rows";
import { RowTile, rowTone } from "../../components/forms/row-look";
import { useDirtyDismiss } from "../../components/forms/use-dirty-dismiss";
import { spacing } from "../../theme";
import { useAuth } from "../auth/context";
import { errorMessage } from "../tasks/data";
import { PageRow, RowGroup, SectionTitle } from "../tasks/page-parts";
import { surfaceNames } from "./agent-activity";
import { cadenceLine } from "./agent-cadence";
import { sendRequest } from "./agent-turn-on";
import { automationPath, triggerOf, useAutomations, whenOf } from "./automation-look";
import { AutomationSchedule } from "./automation-schedule";
import { useSettingsAction } from "./data";
import { LoadState, PageButton, PageNote, PhonePage } from "./phone-page";

const maxSteps = 12;

export function EditAutomationScreen() {
  const { id = "" } = useLocalSearchParams<{ id?: string }>();
  const { state, session } = useAuth();
  const list = useAutomations(!!state.user);
  if (!state.user) return null;
  if (!list.data)
    return (
      <PhonePage refreshScope={["settings"]}>
        <Stack.Screen options={{ title: "Change" }} />
        <LoadState query={list} label="Loading automation" />
      </PhonePage>
    );
  const automation = list.data.automations.find((item) => item.id === id);
  if (!automation) return <Redirect href="/settings/agents" />;
  return (
    <Edit
      key={`${state.user.id}:${session.epoch()}:${id}`}
      saved={automation}
      refetch={list.refetch}
    />
  );
}

type DraftStep = CustomAutomationStep & { id: string };
const draftOf = (steps: readonly CustomAutomationStep[]): DraftStep[] =>
  steps.map((step) => ({ ...step, id: randomUUID() }));
// One key order, whatever order the saved ones came in, so untouched steps compare as the same.
const plain = (steps: readonly CustomAutomationStep[]): CustomAutomationStep[] =>
  steps.map(({ title, text }) => ({ title: title.trim(), text: text.trim() }));
const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);

function Edit({ saved, refetch }: { saved: CustomAutomation; refetch: () => Promise<unknown> }) {
  const action = useSettingsAction();
  const { timeZone } = saved.trigger;
  // What the draft began from. Saving over something newer is refused instead of losing it.
  const [base, setBase] = useState(saved);
  const [name, setName] = useState(saved.name);
  const [request, setRequest] = useState(saved.request);
  const [steps, setSteps] = useState(() => draftOf(saved.steps));
  const [open, setOpen] = useState<string | null>(null);
  const [when, setWhen] = useState(() => whenOf(saved.trigger));
  const [surface, setSurface] = useState(saved.surface);
  const [access, setAccess] = useState(saved.access);
  const trigger = when.repeat === "custom" ? base.trigger : triggerOf(when, timeZone);
  const change = {
    ...(name.trim() === base.name ? {} : { name: name.trim() }),
    ...(request.trim() === base.request ? {} : { request: request.trim() }),
    ...(same(plain(steps), plain(base.steps)) ? {} : { steps: plain(steps) }),
    ...(surface === base.surface ? {} : { hostSurface: surface }),
    ...(same(whenOf(base.trigger), when) ? {} : { trigger }),
    ...(same(access, base.access) ? {} : { access }),
  };
  const dirty = Object.keys(change).length > 0;
  const complete =
    !!name.trim() &&
    !!request.trim() &&
    !!when.time &&
    (steps.length > 0 || !base.steps.length) &&
    steps.every((step) => step.title.trim() && step.text.trim());
  /** Take what changed elsewhere, and keep only what the person changed here. */
  const rebase = (next: CustomAutomation) => {
    if (!("name" in change)) setName(next.name);
    if (!("request" in change)) setRequest(next.request);
    if (!("steps" in change)) setSteps(draftOf(next.steps));
    if (!("trigger" in change)) setWhen(whenOf(next.trigger));
    if (!("hostSurface" in change)) setSurface(next.surface);
    if (!("access" in change)) setAccess(next.access);
    setBase(next);
  };
  const leave = useDirtyDismiss(dirty, action.pending);
  const edit = (id: string, next: Partial<CustomAutomationStep>) =>
    setSteps((all) => all.map((step) => (step.id === id ? { ...step, ...next } : step)));
  const save = async () => {
    const result = await action.run(
      async (api) => {
        try {
          return await api.updateCustomAutomation(saved.id, {
            expectedVersion: base.version,
            ...change,
          });
        } catch (error) {
          // What it says now goes under the draft, so the next Save has the version it needs.
          if (error instanceof ApiClientError && error.status === 409) {
            const latest = await api.listCustomAutomations();
            const next = latest.automations.find(({ id }) => id === saved.id);
            if (next) rebase(next);
          }
          throw error;
        }
      },
      "Saved",
      "Saving…",
      (error) =>
        error instanceof ApiClientError && error.status === 409
          ? "Not saved: it changed somewhere else. Your edits are still here, so save again."
          : errorMessage(error),
    );
    if (!result.ok) return;
    leave();
    if (router.canGoBack()) router.back();
    else router.replace(automationPath(saved.id));
    await refetch();
    // Only new times or another app need the app that runs it. Everything else is read each run.
    const moved = "trigger" in change || "hostSurface" in change;
    if (moved && result.value.request && surface === "claude_code_routine")
      await sendRequest(surface, result.value.request);
  };
  return (
    <PhonePage
      footer={
        <>
          {steps.length < maxSteps && base.steps.length > 0 && (
            <PageButton
              label="Add step"
              disabled={action.pending || !complete}
              onPress={() => {
                const id = randomUUID();
                setSteps((all) => [...all, { id, title: "", text: "" }]);
                setOpen(id);
              }}
            />
          )}
          <PageButton
            primary
            label="Save"
            disabled={!dirty || !complete || action.pending}
            onPress={() => void save()}
          />
        </>
      }
    >
      <Stack.Screen options={{ title: "Change" }} />
      <RowGroup>
        <Field
          label="Name"
          value={name}
          maxLength={60}
          editable={!action.pending}
          onChangeText={(value) => setName(value.replace(/[\r\n]/g, " "))}
        />
        <Field
          label="What it’s for"
          compact={false}
          multiline
          maxLength={2_000}
          value={request}
          editable={!action.pending}
          onChangeText={setRequest}
        />
      </RowGroup>
      {"request" in change && !("steps" in change) && steps.length > 0 && (
        <PageNote text="The next run updates the steps to match. You can also change them here." />
      )}
      {steps.length > 0 && (
        <>
          <SectionTitle title="Steps" />
          <RowGroup>
            {steps.map((step, index) => (
              <View key={step.id}>
                <PageRow
                  leading={<RowTile icon="note" color={rowTone.orange} />}
                  title={step.title || "New step"}
                  detail={`Step ${index + 1}`}
                  onPress={() => setOpen(open === step.id ? null : step.id)}
                />
                {open === step.id && (
                  <View style={{ paddingBottom: spacing.sm }}>
                    <Field
                      label="Step"
                      value={step.title}
                      maxLength={80}
                      placeholder="Write the entry"
                      editable={!action.pending}
                      onChangeText={(title) =>
                        edit(step.id, { title: title.replace(/[\r\n]/g, " ") })
                      }
                    />
                    <Field
                      label="What to do"
                      compact={false}
                      multiline
                      maxLength={1_000}
                      value={step.text}
                      placeholder="In your own words"
                      editable={!action.pending}
                      onChangeText={(text) => edit(step.id, { text })}
                    />
                    <View
                      style={{
                        flexDirection: "row",
                        flexWrap: "wrap",
                        justifyContent: "flex-end",
                        gap: 10,
                        paddingHorizontal: spacing.lg,
                      }}
                    >
                      <PageButton
                        label="Remove"
                        disabled={action.pending || steps.length === 1}
                        onPress={() => setSteps((all) => all.filter(({ id }) => id !== step.id))}
                      />
                      {index > 0 && (
                        <PageButton
                          label="Move up"
                          disabled={action.pending}
                          onPress={() =>
                            setSteps((all) => {
                              const next = [...all];
                              next.splice(index - 1, 0, ...next.splice(index, 1));
                              return next;
                            })
                          }
                        />
                      )}
                    </View>
                  </View>
                )}
              </View>
            ))}
          </RowGroup>
        </>
      )}
      <SectionTitle title="When" />
      <AutomationSchedule
        when={when}
        onWhen={setWhen}
        customLabel={
          whenOf(base.trigger).repeat === "custom" ? cadenceLine(base.trigger) : undefined
        }
        surface={surface}
        onSurface={setSurface}
        access={access}
        onAccess={setAccess}
        timeZone={timeZone}
        disabled={action.pending}
      />
      {"hostSurface" in change && base.taskName && (
        <PageNote
          text={`${surfaceNames[base.surface]} keeps running it until ${surfaceNames[surface]} takes over. Then delete the scheduled task “${base.taskName}” in ${surfaceNames[base.surface]}.`}
        />
      )}
    </PhonePage>
  );
}
