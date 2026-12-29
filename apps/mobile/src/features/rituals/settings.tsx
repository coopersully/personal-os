import { ApiClientError, isConflict } from "@personal-os/api-client";
import {
  type RitualDefinition,
  type RitualDefinitionInput,
  type RitualOccurrence,
  type RitualStep,
  ritualDefinitionInputSchema,
} from "@personal-os/domain";
import { useInfiniteQuery, useQuery, useQueryClient } from "@tanstack/react-query";
import { randomUUID } from "expo-crypto";
import { router, Stack, useLocalSearchParams, usePreventRemove } from "expo-router";
import { useEffect, useRef, useState } from "react";
import { Platform, Text, View } from "react-native";
import { actionToast, dismissToast } from "../../components/action-toast";
import { editorDismissOptions } from "../../components/editor-header";
import { EnumChoice } from "../../components/forms/enum-choice";
import { SectionItem, SectionNote } from "../../components/forms/form-rows";
import { FormSave, FormSaveSpace } from "../../components/forms/form-save";
import { PlanningPicker } from "../../components/forms/planning-picker";
import { ReorderList } from "../../components/forms/reorder-list";
import { useDirtyDismiss } from "../../components/forms/use-dirty-dismiss";
import { Icon } from "../../components/icons";
import { RecordRow } from "../../components/record-row";
import { Screen } from "../../components/screen";
import { exportJsonFile, jsonExportMode } from "../../lib/json-export";
import { plainReason } from "../../lib/plain-reason";
import { leaveTo } from "../../navigation/leave-to";
import { useTheme } from "../../theme";
import { useLooks, useRecordLook } from "../appearance/data";
import { LookRow } from "../appearance/look-editor";
import { lookIcon } from "../appearance/record-icon";
import { useAuth } from "../auth/context";
import { confirmChoice } from "../finances/goal-confirm";
import { Action, Field, ReadState, Section, ToggleRow } from "../goals/controls";
import { useSettingsRefresh } from "../settings/data";
import { SettingsActionRow, SettingsRow } from "../settings/settings-row";
import { ritualDeviceId } from "./device";
import { PhoneRitualEditor } from "./phone-editor";
import { StepSheet, stepSummary } from "./step-editor";

/** The iPhone editor opens on the ritual's path; the browser and the Mac keep their form. */
const phone = Platform.OS !== "web";
type RitualTemplateKind = "morning" | "evening";
function initialDraft(kind: RitualTemplateKind, definition?: RitualDefinition) {
  return {
    owner: definition?.owner ?? ("today" as const),
    template: kind,
    trigger: "schedule" as const,
    windowEnds: definition?.windowEnds ?? ("next_ritual" as const),
    notify: definition?.notify ?? true,
    liveActivity: definition?.liveActivity ?? true,
    title: definition?.title ?? (kind === "morning" ? "Morning" : "Evening"),
    enabled: definition?.enabled ?? false,
    time: definition?.time ?? (kind === "morning" ? "08:00" : "20:00"),
    reminderTime: definition?.reminderTime ?? "",
    steps: definition?.steps ?? [
      { id: randomUUID(), label: "Check in", kind: "checkbox" as const },
    ],
  };
}
export function RitualsSettingsScreen() {
  const { state } = useAuth();
  return <RitualHome key={state.user?.id} />;
}
const timeLabel = (time: string) =>
  new Intl.DateTimeFormat(undefined, {
    timeZone: "UTC",
    hour: "numeric",
    minute: "2-digit",
  }).format(new Date(`2000-01-01T${time}:00Z`));
function RitualHome() {
  const { state, session } = useAuth();
  const api = session.api();
  const client = useQueryClient();
  const key = ["personal-rituals", state.user?.id];
  const definitions = useQuery({
    queryKey: [...key, "definitions"],
    queryFn: () => api.listRituals(),
    enabled: !!state.user,
  });
  const { refresh: refreshDefinitions } = useSettingsRefresh(
    [[...key, "definitions"]],
    [() => definitions.refetch({ throwOnError: true })],
    "Rituals refreshed",
  );
  const looks = useLooks();
  const [pending, setPending] = useState(false);
  const [confirmKind, setConfirmKind] = useState<RitualTemplateKind | null>(null);
  const [confirmation, setConfirmation] = useState("");
  const refresh = async () => {
    await client.invalidateQueries({ queryKey: key });
  };
  const actionLock = useRef(false);
  const action = async (remove?: RitualDefinition) => {
    if (actionLock.current) return;
    actionLock.current = true;
    setPending(true);
    const id = actionToast(remove ? "Deleting ritual data…" : "Preparing export…").loading();
    try {
      if (remove) {
        await api.deleteRitualData(remove.id);
        setConfirmKind(null);
        setConfirmation("");
        void refresh();
        actionToast("Ritual data deleted").success({ id });
      } else {
        const epoch = session.epoch();
        const data = await api.exportRitualData();
        const exported = await exportJsonFile(
          data,
          "nohmi-rituals",
          "nohmi ritual data",
          () => epoch === session.epoch(),
        );
        dismissToast(id);
        if (exported) {
          if (Platform.OS === "web") actionToast("Download requested").success();
          else actionToast("Export shared").unseen();
        }
      }
    } catch (error) {
      actionToast(
        remove ? "Couldn’t delete your ritual data" : "Couldn’t export your ritual data",
      ).error({ id, description: plainReason(error) });
    } finally {
      setPending(false);
      actionLock.current = false;
    }
  };
  return (
    <Screen onRefresh={refreshDefinitions}>
      <Stack.Screen
        options={{
          title: "Rituals",
          ...(phone &&
            editorDismissOptions({ label: "Back", onPress: () => leaveTo("/settings") })),
        }}
      />
      <ReadState
        pending={definitions.isPending}
        error={definitions.isError}
        retry={() => void definitions.refetch()}
      />
      {definitions.data && (
        <Section title={phone ? undefined : "Rituals"}>
          {(["morning", "evening"] as const).map((kind) => {
            const definition = definitions.data.rituals.find((d) => d.template === kind);
            return (
              <SettingsRow
                icon={lookIcon(looks("ritual", definition?.id), definition?.title ?? kind, "clock")}
                key={kind}
                label={kind === "morning" ? "Morning" : "Evening"}
                value={
                  phone
                    ? definition?.enabled
                      ? timeLabel(definition.time)
                      : "Off"
                    : definition
                      ? `${timeLabel(definition.time)} · ${definition.enabled ? "Enabled" : "Disabled"}`
                      : "Not configured"
                }
                onPress={() =>
                  router.push({ pathname: "/settings/rituals/edit", params: { kind } })
                }
              />
            );
          })}
        </Section>
      )}
      <Section title="Records">
        <SettingsRow
          icon="history"
          label="History"
          onPress={() => router.push("/settings/rituals/history")}
        />
        <SettingsActionRow
          icon="send"
          label="Export ritual data"
          disabled={pending || jsonExportMode() === "unavailable"}
          onPress={() => void action()}
        />
      </Section>
      {!!definitions.data?.rituals.length && (
        <Section title="Delete data">
          {(["morning", "evening"] as const)
            .filter((kind) => definitions.data?.rituals.some((d) => d.template === kind))
            .map((kind) => (
              <Action
                key={kind}
                destructive
                disabled={pending}
                onPress={() => {
                  setConfirmation("");
                  setConfirmKind(kind);
                }}
              >
                Delete {kind === "morning" ? "Morning" : "Evening"} data
              </Action>
            ))}
        </Section>
      )}
      {confirmKind && (
        <Section title="Confirm deletion">
          <SectionNote>
            This permanently deletes the definition, answers and history. Type{" "}
            {confirmKind === "morning" ? "Morning" : "Evening"} to confirm.
          </SectionNote>
          <Field label="Ritual name" value={confirmation} onChange={setConfirmation} />
          <Action
            destructive
            disabled={
              pending || confirmation !== (confirmKind === "morning" ? "Morning" : "Evening")
            }
            onPress={() =>
              confirmChoice({
                title: "Permanently delete ritual data?",
                message: "This cannot be undone.",
                cancel: "Cancel",
                accept: "Delete",
                destructive: true,
                onAccept: () => {
                  const definition = definitions.data?.rituals.find(
                    (d) => d.template === confirmKind,
                  );
                  if (definition) void action(definition);
                },
              })
            }
          >
            Permanently delete data
          </Action>
          <Action disabled={pending} onPress={() => setConfirmKind(null)}>
            Cancel deletion
          </Action>
        </Section>
      )}
    </Screen>
  );
}
export function RitualEditorScreen() {
  // Only the legacy link without a kind defaults to Morning.
  const { kind = "morning" } = useLocalSearchParams<{ kind?: string | string[] }>();
  if (kind !== "morning" && kind !== "evening") return <RitualsSettingsScreen />;
  return <RitualTemplateEditor kind={kind} />;
}
/** One ritual's editor; the browser's canonical Settings page names the kind itself. */
export function RitualTemplateEditor({ kind }: { kind: RitualTemplateKind }) {
  const { state, session } = useAuth();
  const client = useQueryClient();
  const key = ["personal-rituals", state.user?.id];
  const definitions = useQuery({
    queryKey: [...key, "definitions"],
    queryFn: () => session.api().listRituals(),
    enabled: !!state.user,
  });
  if (!definitions.data)
    return (
      <Screen>
        <ReadState
          pending={definitions.isPending}
          error={definitions.isError}
          retry={() => void definitions.refetch()}
        />
      </Screen>
    );
  return (
    <RitualEditor
      key={`${state.user?.id}:${kind}`}
      kind={kind}
      definition={definitions.data.rituals.find((d) => d.template === kind)}
      close={() => leaveTo("/settings/rituals")}
      refresh={() => client.invalidateQueries({ queryKey: key })}
    />
  );
}
export function RitualHistoryScreen() {
  const { state } = useAuth();
  return <RitualHistory key={state.user?.id} close={() => leaveTo("/settings/rituals")} />;
}
function RitualEditor({
  kind,
  definition,
  close,
  refresh,
}: {
  kind: RitualTemplateKind;
  definition?: RitualDefinition;
  close: () => void;
  refresh: () => Promise<void>;
}) {
  const { state, session } = useAuth();
  const [baseline] = useState(() => initialDraft(kind, definition));
  const [draft, setDraft] = useState(baseline);
  const [revision, setRevision] = useState(definition?.revision ?? 0);
  const [ritualId, setRitualId] = useState(() => definition?.id ?? randomUUID());
  const look = useRecordLook("ritual", definition?.id);
  const [pending, setPending] = useState(false);
  const [conflict, setConflict] = useState(false);
  const trackers = useQuery({
    queryKey: ["trackers", state.user?.id],
    queryFn: () => session.api().listTrackers(),
    enabled: !!state.user,
  });
  const lock = useRef(false);
  const request = useRef<{ serialized: string; input: RitualDefinitionInput } | null>(null);
  const dirty = JSON.stringify(draft) !== JSON.stringify(baseline);
  const t = useTheme();
  const permitDismiss = useDirtyDismiss(dirty, pending);
  const change = (patch: Partial<typeof draft>) => {
    if (lock.current) return;
    setDraft((current) => ({ ...current, ...patch }));
  };
  const stepChange = (index: number, patch: Partial<RitualStep>) => {
    if (lock.current) return;
    setDraft((current) => ({
      ...current,
      steps: current.steps.map((step, i) => (i === index ? { ...step, ...patch } : step)),
    }));
  };
  const moveStep = (from: number, to: number) => {
    if (lock.current) return;
    setDraft((current) => {
      const steps = [...current.steps];
      const [step] = steps.splice(from, 1);
      if (!step) return current;
      steps.splice(to, 0, step);
      return { ...current, steps };
    });
  };
  const [validateTime, setValidateTime] = useState(false);
  const timeError = ritualDefinitionInputSchema.shape.time.safeParse(draft.time).success
    ? undefined
    : "Time is required. Choose a time such as 08:15.";
  const reminderError = ritualDefinitionInputSchema.shape.reminderTime.safeParse(
    draft.reminderTime || undefined,
  ).success
    ? undefined
    : "Enter a reminder time such as 08:15 or leave it blank.";
  const [openStep, setOpenStep] = useState<string | null>(null);
  const openIndex = draft.steps.findIndex((step) => step.id === openStep);
  const opened = draft.steps[openIndex];
  const save = async () => {
    if (lock.current) return;
    if (!conflict && (timeError || reminderError)) {
      setValidateTime(true);
      return;
    }
    lock.current = true;
    setPending(true);
    const id = actionToast(conflict ? "Loading latest revision…" : "Saving ritual…").loading();
    try {
      if (conflict) {
        const latest = await session.api().listRituals();
        // Another device may have created this template meanwhile: edit that definition.
        const current =
          latest.rituals.find((d) => d.id === ritualId) ??
          latest.rituals.find((d) => d.template === kind);
        if (current) setRitualId(current.id);
        setRevision(current?.revision ?? 0);
        setConflict(false);
        request.current = null;
        dismissToast(id);
        actionToast("Latest revision loaded. Review your draft before saving.").message();
        return;
      }
      const unnamed = draft.steps.findIndex((step) => !step.label.trim());
      if (unnamed >= 0) {
        actionToast(`Step ${unnamed + 1} needs a name.`).error({ id });
        return;
      }
      const serialized = JSON.stringify({
        ...draft,
        revision,
        timeZone: state.user?.planningTimezone,
      });
      if (request.current?.serialized !== serialized) {
        request.current = {
          serialized,
          input: ritualDefinitionInputSchema.parse({
            ...draft,
            reminderTime: draft.reminderTime || undefined,
            timeZone: state.user?.planningTimezone,
            expectedRevision: revision,
            requestId: randomUUID(),
            deviceId: await ritualDeviceId(),
          }),
        };
      }
      await session.api().saveRitual(ritualId, request.current.input);
      await look.saveFor(ritualId);
      actionToast("Ritual saved").success({ id });
      void refresh();
      permitDismiss();
      close();
    } catch (error) {
      if (isConflict(error)) setConflict(true);
      actionToast("Couldn’t save this ritual").error({ id, description: plainReason(error) });
    } finally {
      setPending(false);
      lock.current = false;
    }
  };
  const addStep = () => {
    const id = randomUUID();
    change({ steps: [...draft.steps, { id, label: "", kind: "checkbox" }] });
    setOpenStep(id);
  };
  const saveDisabled = pending || !dirty || conflict || !state.user?.planningTimezone;
  const name = (
    <Section>
      <Field
        disabled={pending}
        label="Title"
        value={draft.title}
        onChange={(title) => change({ title })}
      />
      <LookRow
        record={look}
        name={draft.title}
        fallback="clock"
        describe="Start the day slowly."
        colorless
        disabled={pending}
      />
    </Section>
  );
  const reminder = (
    <>
      <PlanningPicker
        disabled={pending}
        mode="time"
        optional
        timeZone={state.user?.planningTimezone ?? "UTC"}
        error={validateTime && !timeError ? reminderError : undefined}
        label="Reminder time (optional)"
        value={draft.reminderTime}
        onChange={(reminderTime) => change({ reminderTime })}
      />
      <SectionNote>
        Uses your Profile timezone: {state.user?.planningTimezone ?? "Set a timezone in Profile"}
      </SectionNote>
    </>
  );
  const recover = conflict && (
    <Action disabled={pending} onPress={() => void save()}>
      Load latest revision and keep draft
    </Action>
  );
  return (
    <View style={{ flex: 1, backgroundColor: t.canvas }}>
      <Stack.Screen
        options={{
          title: phone
            ? draft.title.trim() || "Ritual"
            : kind === "morning"
              ? "Morning ritual"
              : "Evening ritual",
          gestureEnabled: !dirty,
          ...editorDismissOptions({
            label: dirty ? "Cancel" : "Close",
            disabled: pending,
            onPress: close,
          }),
          // Back and the X do the same thing, and either one asks before losing a change.
          ...(phone && { headerBackVisible: true }),
        }}
      />
      {phone ? (
        <PhoneRitualEditor
          kind={kind}
          steps={draft.steps}
          time={draft.time}
          timeZone={state.user?.planningTimezone ?? "UTC"}
          liveActivity={draft.liveActivity}
          enabled={baseline.enabled ? undefined : draft.enabled}
          disabled={pending}
          saveDisabled={saveDisabled}
          notice={recover && <Section>{recover}</Section>}
          more={
            <>
              {name}
              <Section>
                {baseline.enabled && (
                  <ToggleRow
                    label="On"
                    value={draft.enabled}
                    onChange={(enabled) => change({ enabled })}
                    disabled={pending}
                  />
                )}
                {reminder}
              </Section>
            </>
          }
          onOpenStep={(step) => setOpenStep(step.id)}
          onMoveStep={moveStep}
          onAddStep={addStep}
          onSave={() => void save()}
          onChange={change}
        />
      ) : (
        <Screen>
          {name}
          <Section>
            <ToggleRow
              label="On"
              value={draft.enabled}
              onChange={(enabled) => change({ enabled })}
              disabled={pending}
            />
            <PlanningPicker
              disabled={pending}
              mode="time"
              timeZone={state.user?.planningTimezone ?? "UTC"}
              error={validateTime ? timeError : undefined}
              label="Time"
              value={draft.time}
              onChange={(time) => change({ time })}
            />
            {reminder}
          </Section>
          <Section title="Steps">
            <ReorderList
              items={draft.steps}
              disabled={pending}
              label={(step, index) =>
                `Step ${index + 1}, ${step.label.trim() || "No name yet"}, ${stepSummary(step)}`
              }
              onOpen={(step) => setOpenStep(step.id)}
              onMove={moveStep}
            >
              {(step) => (
                <>
                  <Text numberOfLines={1} style={{ color: t.ink, fontSize: 17 }}>
                    {step.label.trim() || "No name yet"}
                  </Text>
                  <Text numberOfLines={1} style={{ color: t.secondary, fontSize: 13 }}>
                    {stepSummary(step)}
                  </Text>
                </>
              )}
            </ReorderList>
            <SettingsActionRow
              icon="add"
              label="Add step"
              disabled={pending || draft.steps.length >= 20}
              onPress={addStep}
            />
            {recover}
          </Section>
        </Screen>
      )}
      {opened && (
        <StepSheet
          key={opened.id}
          step={opened}
          index={openIndex}
          count={draft.steps.length}
          trackers={trackers.data?.trackers ?? []}
          disabled={pending}
          onChange={(patch) => stepChange(openIndex, patch)}
          onMove={(by) => moveStep(openIndex, openIndex + by)}
          onRemove={() => {
            change({ steps: draft.steps.filter((step) => step.id !== opened.id) });
            setOpenStep(null);
          }}
          onClose={() => setOpenStep(null)}
        />
      )}
      {phone ? (
        <FormSaveSpace />
      ) : (
        <FormSave footer disabled={saveDisabled} onPress={() => void save()} />
      )}
    </View>
  );
}
function RitualHistory({ close }: { close: () => void }) {
  const t = useTheme();
  const { state, session } = useAuth();
  const [ritualId, setRitualId] = useState("all");
  const rituals = useQuery({
    queryKey: ["personal-rituals", state.user?.id, "definitions"],
    queryFn: () => session.api().listRituals(),
    enabled: !!state.user,
  });
  const [status, setStatus] = useState("all");
  const [search, setSearch] = useState("");
  const [dateFrom, setDateFrom] = useState("");
  const [dateTo, setDateTo] = useState("");
  const [sort, setSort] = useState<"newest" | "oldest">("newest");
  const [selectedDetail, setDetail] = useState<RitualOccurrence | null>(null);
  const filters = {
    ritualId: ritualId === "all" ? undefined : ritualId,
    status: status === "all" ? undefined : (status as RitualOccurrence["status"]),
    search,
    dateFrom,
    dateTo,
    sort,
  };
  const history = useInfiniteQuery({
    queryKey: ["personal-rituals", state.user?.id, "history", filters],
    initialPageParam: undefined as string | undefined,
    queryFn: ({ pageParam }) => session.api().listRitualHistory(pageParam, filters),
    getNextPageParam: (page) => page.nextCursor ?? undefined,
    enabled: !!state.user,
  });
  const denied =
    history.error instanceof ApiClientError &&
    (history.error.status === 401 || history.error.status === 403);
  // Native events can outlive their row. Keep denial latched through retry, then accept only
  // selections from the currently authorized page objects rather than a queued old snapshot.
  const denialLatch = useRef(false);
  if (denied) denialLatch.current = true;
  else if (history.isSuccess && history.isFetchedAfterMount && history.data)
    denialLatch.current = false;
  const selectionBoundary = useRef<{ blocked: boolean; items: RitualOccurrence[] }>({
    blocked: true,
    items: [],
  });
  selectionBoundary.current = {
    blocked: denialLatch.current,
    items: history.data?.pages.flatMap((page) => page.items) ?? [],
  };
  const rows = history.data?.pages.flatMap((page) => page.items) ?? [];
  const selectDetail = (item: RitualOccurrence) => {
    const current = selectionBoundary.current;
    if (current.blocked || !current.items.includes(item)) return;
    setDetail(item);
  };
  const detail = denialLatch.current ? null : selectedDetail;
  useEffect(() => {
    if (denied) setDetail(null);
  }, [denied]);
  usePreventRemove(!!detail, () => setDetail(null));
  const { refresh: refreshHistory } = useSettingsRefresh(
    [["personal-rituals", state.user?.id, "history", filters]],
    [() => history.refetch({ throwOnError: true })],
    "Ritual history refreshed",
  );
  return (
    <Screen onRefresh={refreshHistory}>
      <Stack.Screen
        options={{
          title: detail ? "Ritual history details" : "Ritual history",
          ...editorDismissOptions({
            label: "Back",
            onPress: () => (detail ? setDetail(null) : close()),
          }),
        }}
      />
      {detail ? (
        <>
          <Section title="Occurrence">
            <SectionNote ink>
              {detail.definition.title} · {detail.scheduledLocalDate} · {detail.status}
            </SectionNote>
            <SectionNote>
              Timezone: {detail.timeZone}; revision {detail.definitionRevision}; due {detail.dueAt},
              expires {detail.expiresAt}; settled {detail.settledAt ?? "Not settled"}
            </SectionNote>
          </Section>
          <Section title="Steps">
            {detail.definition.steps.map((step) => (
              <SectionNote ink key={step.id}>
                {step.label} ({step.kind}
                {step.optional ? ", optional" : ""})
              </SectionNote>
            ))}
          </Section>
          {(detail.responses.length > 0 ||
            detail.actions.length > 0 ||
            !!detail.optionalFollowUp) && (
            <Section title="Activity">
              {detail.responses.map((response) => (
                <SectionNote ink key={response.id}>
                  {detail.definition.steps.find((s) => s.id === response.stepId)?.label ??
                    response.stepId}
                  : {String(response.value)} · {response.submitted ? "Submitted" : "Draft"} ·
                  observed {response.observedAt} · recorded {response.recordedAt}
                </SectionNote>
              ))}
              {detail.actions.map((action) => (
                <SectionNote ink key={action.id}>
                  {action.kind} · {action.outcome} · count {action.count} · observed{" "}
                  {action.observedAt} · recorded {action.recordedAt}
                </SectionNote>
              ))}
              {detail.optionalFollowUp && (
                <SectionNote ink>
                  Optional follow-up due {detail.optionalFollowUp.dueAt}:{" "}
                  {detail.optionalFollowUp.stepIds.join(", ")}
                </SectionNote>
              )}
            </Section>
          )}
        </>
      ) : (
        <>
          <Section title="Filters">
            <EnumChoice
              label="Ritual"
              value={ritualId}
              options={[
                { label: "All rituals", value: "all" },
                ...(rituals.data?.rituals ?? []).map((ritual) => ({
                  label: ritual.title,
                  value: ritual.id,
                })),
              ]}
              onChange={setRitualId}
            />
            <EnumChoice
              label="Status"
              value={status}
              options={[
                "all",
                "pending",
                "completed",
                "skipped",
                "missed",
                "cancelled_configuration",
              ].map((value) => ({
                value,
                label: value
                  .split("_")
                  .map((word) => word[0]?.toUpperCase() + word.slice(1))
                  .join(" "),
              }))}
              onChange={setStatus}
            />
            <Field label="Search history" value={search} onChange={setSearch} />
            <PlanningPicker
              mode="date"
              optional
              timeZone={state.user?.planningTimezone ?? "UTC"}
              label="From date"
              value={dateFrom}
              onChange={setDateFrom}
            />
            <PlanningPicker
              label="To date"
              mode="date"
              optional
              timeZone={state.user?.planningTimezone ?? "UTC"}
              value={dateTo}
              onChange={setDateTo}
            />
            <EnumChoice
              label="Order"
              pair
              value={sort}
              options={[
                { label: "Newest first", value: "newest" },
                { label: "Oldest first", value: "oldest" },
              ]}
              onChange={(value) => setSort(value as "newest" | "oldest")}
            />
          </Section>
          <ReadState
            pending={history.isPending}
            error={history.isError}
            retry={() => void history.refetch()}
          />
          {rows.length > 0 && (
            <Section title="History">
              {rows.map((item) => (
                <SectionItem key={item.id}>
                  <RecordRow
                    leading={<Icon name="clock" color={t.secondary} />}
                    title={item.definition.title}
                    subtitle={`${item.scheduledLocalDate} · ${item.status}`}
                    onPress={() => selectDetail(item)}
                  />
                </SectionItem>
              ))}
              {history.hasNextPage && (
                <Action
                  disabled={history.isFetchingNextPage}
                  onPress={() => void history.fetchNextPage()}
                >
                  Load more history
                </Action>
              )}
            </Section>
          )}
          {history.isSuccess && rows.length === 0 && (
            <Section>
              <SectionNote>No matching history.</SectionNote>
            </Section>
          )}
        </>
      )}
    </Screen>
  );
}
