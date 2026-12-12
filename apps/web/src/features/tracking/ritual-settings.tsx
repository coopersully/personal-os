import {
  defaultRitualReminderTime,
  type RitualDefinition,
  type RitualState,
  type RitualStep,
  type RitualStepSource,
  type RitualStepType,
  ritualDefinitionInputSchema,
  ritualSourceLabels,
  ritualStepSources,
  ritualStepSuggestion,
  ritualStepType,
  sundayPlanDefaults,
} from "@personal-os/domain";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Reorder, useDragControls } from "motion/react";
import { type ReactNode, useEffect, useRef, useState } from "react";
import { toast } from "sonner";
import { DataViewLoading, DataViewRecovery } from "@/components/data-view-state";
import { ReorderHandle } from "@/components/reorder-handle";
import {
  ResponsiveDialog as Dialog,
  ResponsiveDialogClose as DialogClose,
  ResponsiveDialogContent as DialogContent,
  ResponsiveDialogDescription as DialogDescription,
  ResponsiveDialogFooter as DialogFooter,
  ResponsiveDialogHeader as DialogHeader,
  ResponsiveDialogTitle as DialogTitle,
  ResponsiveDialogTrigger as DialogTrigger,
  ResponsiveDialogBody,
} from "@/components/responsive-dialog";
import { api } from "../../api.js";
import { useConfirmAction } from "../../components/confirm-action.js";
import { DependentSetting } from "../../components/dependent-setting.js";
import { ActivityIcon, ChevronRightIcon, PlusIcon } from "../../components/icons.js";
import {
  Field,
  FieldDescription,
  FieldGroup,
  FieldLabel,
} from "../../components/settings-field.js";
import { SettingsRecordAction } from "../../components/settings-record.js";
import { Button } from "../../components/ui/button.js";
import { Card, CardContent } from "../../components/ui/card.js";
import { Checkbox } from "../../components/ui/checkbox.js";
import { Input } from "../../components/ui/input.js";
import { ItemGroup } from "../../components/ui/item.js";
import { NativeSelect, NativeSelectOption } from "../../components/ui/native-select.js";
import { Switch } from "../../components/ui/switch.js";
import { Textarea } from "../../components/ui/textarea.js";
import { classifyMutationError } from "../../lib/feedback.js";
import { useSettingsError } from "../../lib/settings-feedback.js";
import { isDesktop } from "../desktop/bridge.js";
import { ritualDeviceId, showRitualPreview } from "../desktop/ritual-bridge.js";
import { ProfileRow, ProfileSection } from "../settings/profile-rows.js";
import { SettingsBento, SettingsSection } from "../settings/settings-layout.js";
import { settingsPath } from "../settings/settings-routes.js";
import { RitualDataAction } from "./ritual-data-action.js";
import { RitualHistory } from "./ritual-history.js";
import { RitualLocal } from "./ritual-local.js";
import { makeRitualPreview, RitualPreview } from "./ritual-preview.js";
import { RitualSettingsProgress } from "./ritual-settings-progress.js";
import { RitualSkyPreview } from "./ritual-sky-preview.js";

const responseTypes: { value: RitualStep["kind"]; label: string }[] = [
  { value: "checkbox", label: "Checkbox" },
  { value: "short_text", label: "Short entry" },
  { value: "time", label: "Time entry" },
  { value: "date", label: "Date entry" },
  { value: "number", label: "Number entry" },
  { value: "multiple_choice", label: "Multiple choice" },
];
const stepTypes: { value: RitualStepType; label: string }[] = [
  { value: "ask", label: "Ask: a question you answer" },
  { value: "show", label: "Show: a live view, nothing to fill in" },
  { value: "decide", label: "Decide: what waits on you, then Done" },
];
const stepTypeNames: Record<RitualStepType, string> = {
  ask: "Ask",
  show: "Show",
  decide: "Decide",
};
/** The change that turns a step into another type, keeping its prompt and days. */
function stepTypeChange(type: RitualStepType): Partial<RitualStep> {
  if (type === "ask") return { type: undefined, source: undefined };
  return { type, source: ritualStepSources[type][0], kind: "checkbox", options: undefined };
}
export function RitualSettings({
  timeZone,
  view = "morning",
  content = "all",
}: {
  timeZone: string;
  content?: "all" | "checklist";
  view?: "overview" | "morning" | "evening" | "history";
}) {
  const query = useQuery({ queryKey: ["rituals"], queryFn: api.listRituals });
  // History owns its own collection query; a definitions failure must not block it.
  if (view === "history") return <RitualHistory />;
  if (query.isPending) return <DataViewLoading label="Loading ritual settings" />;
  if (!query.data)
    return (
      <DataViewRecovery
        query={query}
        title="Couldn’t load ritual settings."
        unavailableLabel="Ritual settings unavailable"
      />
    );
  return (
    <div className="settings-stack">
      <DataViewRecovery
        query={query}
        title="Couldn’t refresh ritual settings."
        unavailableLabel="Ritual settings unavailable"
      />
      {view === "overview" ? (
        <>
          {(["morning", "evening", "sunday_plan"] as const).map((kind) => (
            <RitualForm
              key={kind}
              kind={kind}
              content={kind === "sunday_plan" ? "all" : "schedule"}
              definition={query.data.rituals.find((d) => d.template === kind)}
              timeZone={timeZone}
            />
          ))}
          <ProfileSection title="History">
            <ProfileRow
              label="Ritual History"
              icon={
                <span className="settings-subsection__icon">
                  <ActivityIcon />
                </span>
              }
              to={settingsPath("ritual-history")}
            />
          </ProfileSection>
          <div className="flex justify-end">
            <RitualDataAction />
          </div>
        </>
      ) : view === "morning" || view === "evening" ? (
        <RitualForm
          key={view}
          kind={view}
          content={content}
          definition={query.data.rituals.find((d) => d.template === view)}
          timeZone={timeZone}
        />
      ) : null}
    </div>
  );
}
function initialDraft(
  kind: "morning" | "evening" | "sunday_plan",
  definition: RitualDefinition | undefined,
  timeZone: string,
) {
  const preset = kind === "sunday_plan" ? sundayPlanDefaults : undefined;
  const time = definition?.time ?? preset?.time ?? (kind === "morning" ? "06:00" : "21:00");
  return {
    owner: definition?.owner ?? preset?.owner ?? ("today" as const),
    template: kind,
    title:
      definition?.title === "Good night"
        ? "Good evening"
        : (definition?.title ?? preset?.title ?? `Good ${kind}`),
    enabled: definition?.enabled ?? false,
    trigger: definition?.trigger ?? ("schedule" as const),
    eventKind: definition?.eventKind ?? null,
    windowEnds: definition?.windowEnds ?? preset?.windowEnds ?? ("next_ritual" as const),
    notify: definition?.notify ?? true,
    liveActivity: definition?.liveActivity ?? true,
    reminderTime: defaultRitualReminderTime(definition ?? { template: kind, time }),
    time,
    timeZone,
    steps: definition?.steps ??
      preset?.steps ?? [
        { id: crypto.randomUUID(), label: "Brush your teeth", kind: "checkbox" as const },
        { id: crypto.randomUUID(), label: "Journal", kind: "short_text" as const },
      ],
  };
}
function RitualForm({
  kind,
  content,
  definition,
  timeZone,
}: {
  kind: "morning" | "evening" | "sunday_plan";
  content: "all" | "schedule" | "checklist";
  definition?: RitualDefinition | undefined;
  timeZone: string;
}) {
  const cache = useQueryClient();
  const label = kind === "sunday_plan" ? "Sunday plan" : kind === "morning" ? "Morning" : "Evening";
  const [draft, setDraft] = useState(() => initialDraft(kind, definition, timeZone));
  const revision = useRef(definition?.revision ?? 0);
  // A new ritual gets its ID here, so retried creates stay one ritual.
  const ritualId = useRef(definition?.id ?? crypto.randomUUID());
  const saved = useRef(JSON.stringify(draft));
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [preview, setPreview] = useState<RitualState | null>(null);
  const [opening, setOpening] = useState(false);
  const [actionError, setActionError] = useState("");
  useSettingsError(error, error);
  useSettingsError(actionError, actionError);
  const draftRef = useRef(draft);
  draftRef.current = draft;
  const previousDefinitionId = useRef(definition?.id);
  useEffect(() => {
    if (previousDefinitionId.current && !definition) {
      const reset = initialDraft(kind, undefined, timeZone);
      revision.current = 0;
      ritualId.current = crypto.randomUUID();
      saved.current = JSON.stringify(reset);
      setDraft(reset);
      setError("");
      setPreview(null);
    }
    if (definition) ritualId.current = definition.id;
    if (!busy && definition && definition.revision > revision.current) {
      const remote = initialDraft(kind, definition, timeZone);
      const base = JSON.parse(saved.current) as typeof draft;
      const local = draftRef.current;
      const rebased = { ...remote };
      // Keep edited fields; adopt remote updates to everything still untouched locally.
      for (const key of [
        "title",
        "enabled",
        "time",
        "reminderTime",
        "liveActivity",
        "notify",
        "timeZone",
        "steps",
      ] as const) {
        if (JSON.stringify(local[key]) !== JSON.stringify(base[key])) {
          Object.assign(rebased, { [key]: local[key] });
        }
      }
      revision.current = definition.revision;
      saved.current = JSON.stringify(remote);
      setDraft(rebased);
    }
    if (!busy) {
      const base = JSON.parse(saved.current) as typeof draft;
      if (base.timeZone !== timeZone) {
        const local = draftRef.current;
        saved.current = JSON.stringify({ ...base, timeZone });
        setDraft({ ...local, timeZone });
      }
    }
    previousDefinitionId.current = definition?.id;
  }, [definition, kind, timeZone, busy]);
  const serialized = JSON.stringify(draft);
  const dirty = serialized !== saved.current;
  const input = ritualDefinitionInputSchema.safeParse({
    ...draft,
    requestId: crypto.randomUUID(),
    deviceId: ritualDeviceId(),
    expectedRevision: revision.current,
  });
  useEffect(() => {
    if (!dirty || busy || error) return;
    const value = ritualDefinitionInputSchema.safeParse({
      ...JSON.parse(serialized),
      requestId: crypto.randomUUID(),
      deviceId: ritualDeviceId(),
      expectedRevision: revision.current,
    });
    if (!value.success) return;
    const timer = setTimeout(() => {
      setBusy(true);
      void api
        // A successful retry can refresh only the revision, leaving serialized
        // fields unchanged. Read its current value when the debounce dispatches.
        .saveRitual(ritualId.current, { ...value.data, expectedRevision: revision.current })
        .then((result) => {
          revision.current = result.revision;
          saved.current = serialized;
          cache.setQueryData<{ rituals: RitualDefinition[] }>(["rituals"], (old) => ({
            rituals: [...(old?.rituals ?? []).filter((item) => item.id !== result.id), result],
          }));
          void cache.invalidateQueries({ queryKey: ["rituals"] });
        })
        .catch(async (e: unknown) => {
          setError(
            classifyMutationError(e, {
              action: "save ritual settings",
              form: true,
              safeToRetry: false,
            }).message,
          );
          if (typeof e === "object" && e !== null && "status" in e && e.status === 409) {
            try {
              const latest = await api.listRituals();
              cache.setQueryData(["rituals"], latest);
              setError(
                "This ritual changed elsewhere. Your edits are preserved. Retry saving to apply them",
              );
            } catch {
              setError(
                "Unable to refresh changed settings. Your edits are preserved. Retry saving to reconnect",
              );
            }
          }
        })
        .finally(() => setBusy(false));
    }, 500);
    return () => clearTimeout(timer);
  }, [serialized, dirty, busy, error, cache]);
  async function retrySaving() {
    setBusy(true);
    try {
      const latest = await api.listRituals();
      cache.setQueryData(["rituals"], latest);
      setError("");
    } catch (e) {
      setError(
        classifyMutationError(e, { action: "refresh ritual settings", safeToRetry: true }).message,
      );
    } finally {
      setBusy(false);
    }
  }
  function patch(value: Partial<typeof draft>) {
    setError("");
    setDraft((old) => ({ ...old, ...value }));
  }
  function update(id: string, value: Partial<RitualStep>) {
    patch({ steps: draft.steps.map((step) => (step.id === id ? { ...step, ...value } : step)) });
  }
  function move(index: number, offset: number) {
    const steps = [...draft.steps];
    [steps[index], steps[index + offset]] = [steps[index + offset]!, steps[index]!];
    patch({ steps });
  }
  const previewDefinition: RitualDefinition = {
    ...draft,
    id: ritualId.current,
    revision: revision.current || 1,
    enabledAt: definition?.enabledAt ?? new Date().toISOString(),
  };
  async function show() {
    setOpening(true);
    setActionError("");
    try {
      const state = await makeRitualPreview(previewDefinition);
      if (isDesktop()) await showRitualPreview(state);
      else setPreview(state);
    } catch (e) {
      setActionError(
        classifyMutationError(e, { action: "show this ritual", safeToRetry: true }).message,
      );
    } finally {
      setOpening(false);
    }
  }
  return (
    <SettingsBento>
      {content !== "checklist" ? (
        <div className="flex flex-col gap-4">
          <SettingsSection
            layout="rows"
            title={`${label} Ritual`}
            headerAside={
              <RitualSkyPreview
                kind={kind === "sunday_plan" ? "evening" : kind}
                disabled={!input.success || busy || dirty || opening}
                onPreview={() => void show()}
              />
            }
            headerContent={
              content === "schedule" ? (
                <RitualSettingsProgress definition={definition ?? previewDefinition} />
              ) : null
            }
            description={
              kind === "sunday_plan"
                ? "Choose which tasks get time this week. The plan opens only when you choose it."
                : kind === "morning"
                  ? "Start your day with intention. From your chosen time, a ritual card waits at the top of Today and opens into your steps when you are ready. You can skip it with one tap."
                  : "Wind down and prepare for tomorrow. From your chosen time, a ritual card waits at the top of Today and opens into your evening steps when you are ready. You can skip it with one tap."
            }
          >
            <FieldGroup>
              <Field orientation="horizontal">
                <Switch
                  id={`${kind}-enabled`}
                  checked={draft.enabled}
                  onCheckedChange={(v) => patch({ enabled: v === true })}
                />
                <FieldLabel htmlFor={`${kind}-enabled`}>
                  Enable {label.toLowerCase()} ritual
                </FieldLabel>
              </Field>
              {kind === "sunday_plan" &&
                (["notify", "liveActivity"] as const).map((field) => (
                  <Field orientation="horizontal" key={field}>
                    <Switch
                      id={field}
                      checked={draft[field]}
                      onCheckedChange={(value) => patch({ [field]: value })}
                    />
                    <FieldLabel htmlFor={field}>
                      {field === "notify" ? "Notifications" : "Live Activity"}
                    </FieldLabel>
                  </Field>
                ))}
              <DependentSetting
                enabled={draft.enabled}
                reason={`Turn on Enable ${label.toLowerCase()} ritual to change its schedule and reminder time.`}
              >
                <Field>
                  <FieldLabel htmlFor={`${kind}-time`}>Available from</FieldLabel>
                  <Input
                    id={`${kind}-time`}
                    type="time"
                    disabled={!draft.enabled}
                    value={draft.time}
                    onChange={(e) => patch({ time: e.target.value })}
                  />
                  <FieldDescription>Stays available until you complete or skip it</FieldDescription>
                </Field>
                <Field>
                  <FieldLabel htmlFor={`${kind}-reminder-time`}>{label} reminder time</FieldLabel>
                  <Input
                    id={`${kind}-reminder-time`}
                    type="time"
                    disabled={!draft.enabled}
                    value={draft.reminderTime}
                    onChange={(event) => patch({ reminderTime: event.target.value })}
                  />
                  <FieldDescription>
                    Default for optional steps you choose to do later
                  </FieldDescription>
                </Field>
              </DependentSetting>
            </FieldGroup>
            {content === "schedule" ? (
              <div className="settings-divider-before">
                <ProfileRow
                  label="Steps"
                  value={`${draft.steps.length} steps`}
                  to={settingsPath(kind === "morning" ? "ritual-morning" : "ritual-evening")}
                />
              </div>
            ) : null}
          </SettingsSection>
          <div className="flex justify-end gap-2">
            <RitualDataAction ritual={definition} disabled={busy || dirty || opening} />
          </div>
          <div className="flex flex-col items-start gap-3 empty:hidden">
            {isDesktop() ? (
              <>
                <RitualLocal />
                <div className="flex min-w-0 flex-col items-start gap-2">
                  <Button
                    asChild={!dirty && !busy}
                    disabled={dirty || busy}
                    variant="ghost"
                    size="sm"
                  >
                    {dirty || busy ? (
                      "Background settings"
                    ) : (
                      <a href="/settings?page=desktop">Background settings</a>
                    )}
                  </Button>
                  {dirty || busy ? (
                    <p className="text-sm text-muted-foreground">
                      Save routine changes before leaving this page.
                    </p>
                  ) : null}
                </div>
              </>
            ) : null}
            {error ? (
              <Button variant="ghost" onClick={() => void retrySaving()}>
                Retry saving
              </Button>
            ) : null}
            {dirty && !input.success ? (
              <p>Complete each ritual step with a label and valid answer options to save.</p>
            ) : null}
          </div>
        </div>
      ) : null}
      {content !== "schedule" ? (
        <SettingsSection
          layout="rows"
          title="Steps"
          action={
            <SettingsRecordAction
              label="Add step"
              disabled={draft.steps.length >= 20}
              onClick={() =>
                patch({
                  steps: [...draft.steps, { id: crypto.randomUUID(), label: "", kind: "checkbox" }],
                })
              }
            >
              <PlusIcon />
            </SettingsRecordAction>
          }
        >
          <div className="flex flex-col gap-5">
            {ritualStepSuggestion(draft.steps.length) ? (
              <p className="text-xs text-muted-foreground">
                {ritualStepSuggestion(draft.steps.length)}
              </p>
            ) : null}
            <Reorder.Group
              as="div"
              axis="y"
              values={draft.steps}
              onReorder={(steps) => patch({ steps })}
            >
              <ItemGroup className="gap-0">
                {draft.steps.map((step, index) => (
                  <SortableStep
                    key={step.id}
                    step={step}
                    index={index}
                    count={draft.steps.length}
                    remove={() => patch({ steps: draft.steps.filter((s) => s.id !== step.id) })}
                    move={(offset) => move(index, offset)}
                  >
                    <FieldGroup>
                      <Field>
                        <FieldLabel htmlFor={`${kind}-${step.id}`}>Prompt</FieldLabel>
                        <Input
                          id={`${kind}-${step.id}`}
                          value={step.label}
                          maxLength={240}
                          onChange={(e) => update(step.id, { label: e.target.value })}
                        />
                      </Field>
                      <Field>
                        <FieldLabel htmlFor={`${kind}-${step.id}-step-type`}>Step</FieldLabel>
                        <NativeSelect
                          id={`${kind}-${step.id}-step-type`}
                          value={ritualStepType(step)}
                          onChange={(e) =>
                            update(step.id, stepTypeChange(e.target.value as RitualStepType))
                          }
                        >
                          {stepTypes.map((type) => (
                            <NativeSelectOption key={type.value} value={type.value}>
                              {type.label}
                            </NativeSelectOption>
                          ))}
                        </NativeSelect>
                      </Field>
                      {ritualStepType(step) !== "ask" ? (
                        <Field>
                          <FieldLabel htmlFor={`${kind}-${step.id}-source`}>
                            {ritualStepType(step) === "show" ? "Shows" : "Decides on"}
                          </FieldLabel>
                          <NativeSelect
                            id={`${kind}-${step.id}-source`}
                            value={step.source ?? ""}
                            onChange={(e) =>
                              update(step.id, { source: e.target.value as RitualStepSource })
                            }
                          >
                            {ritualStepSources[ritualStepType(step) as "show" | "decide"].map(
                              (source) => (
                                <NativeSelectOption key={source} value={source}>
                                  {ritualSourceLabels[source]}
                                </NativeSelectOption>
                              ),
                            )}
                          </NativeSelect>
                        </Field>
                      ) : (
                        <Field>
                          <FieldLabel htmlFor={`${kind}-${step.id}-type`}>Response type</FieldLabel>
                          <NativeSelect
                            id={`${kind}-${step.id}-type`}
                            value={step.kind}
                            onChange={(e) => {
                              const nextKind = e.target.value as RitualStep["kind"];
                              update(step.id, {
                                kind: nextKind,
                                options:
                                  nextKind === "multiple_choice"
                                    ? (step.options ?? ["Yes", "No"])
                                    : undefined,
                              });
                            }}
                          >
                            {responseTypes.map((type) => (
                              <NativeSelectOption key={type.value} value={type.value}>
                                {type.label}
                              </NativeSelectOption>
                            ))}
                          </NativeSelect>
                        </Field>
                      )}
                      <Field>
                        <FieldLabel htmlFor={`${kind}-${step.id}-requirement`}>Required</FieldLabel>
                        <Switch
                          id={`${kind}-${step.id}-requirement`}
                          checked={!step.optional}
                          onCheckedChange={(required) => update(step.id, { optional: !required })}
                        />
                      </Field>
                      <StepDays
                        id={`${kind}-${step.id}`}
                        days={step.days}
                        onChange={(days) => update(step.id, { days })}
                      />
                      {step.kind === "multiple_choice" ? (
                        <Field>
                          <FieldLabel htmlFor={`${kind}-${step.id}-options`}>Choices</FieldLabel>
                          <Textarea
                            id={`${kind}-${step.id}-options`}
                            value={step.options?.join("\n") ?? ""}
                            onChange={(e) =>
                              update(step.id, { options: e.target.value.split("\n") })
                            }
                          />
                          <FieldDescription>
                            One choice per line, between 2 and 12 choices
                          </FieldDescription>
                        </Field>
                      ) : null}
                    </FieldGroup>
                  </SortableStep>
                ))}
              </ItemGroup>
            </Reorder.Group>
          </div>
        </SettingsSection>
      ) : null}
      {content === "checklist" && error ? (
        <Button variant="secondary" onClick={() => void retrySaving()}>
          Retry saving
        </Button>
      ) : null}
      {preview ? <RitualPreview state={preview} onClose={() => setPreview(null)} /> : null}
    </SettingsBento>
  );
}

function SortableStep({
  step,
  index,
  count,
  move,
  remove,
  children,
}: {
  step: RitualStep;
  index: number;
  count: number;
  move: (offset: number) => void;
  children: ReactNode;
  remove: () => void;
}) {
  const controls = useDragControls();
  const [open, setOpen] = useState(!step.label);
  const [dragging, setDragging] = useState(false);
  const { confirm, confirmation } = useConfirmAction();
  return (
    <Reorder.Item
      as="div"
      role="listitem"
      value={step}
      dragListener={false}
      dragControls={controls}
      data-dragging={dragging || undefined}
      onDragStart={() => setDragging(true)}
      onDragEnd={() => setDragging(false)}
      className="ritual-step-row settings-inline-row relative flex min-h-12 items-center gap-2 px-4 py-2"
    >
      <Dialog open={open} onOpenChange={setOpen}>
        <ReorderHandle
          controls={controls}
          label={`Reorder step ${index + 1}`}
          onMove={move}
          canMoveUp={index > 0}
          canMoveDown={index < count - 1}
        />
        <DialogTrigger asChild>
          <Button
            variant="ghost"
            aria-label={`Edit step ${index + 1}`}
            className="ritual-step-trigger h-auto min-h-12 min-w-0 flex-1 justify-between gap-8 rounded-none px-0 py-2 text-left"
          >
            <span className="min-w-0">
              <span className="block truncate font-medium">
                {step.label || `New step ${index + 1}`}
              </span>
              <span className="block truncate text-xs font-normal text-muted-foreground">
                {`${ritualStepType(step) === "ask" ? (responseTypes.find((type) => type.value === step.kind)?.label ?? step.kind) : `${stepTypeNames[ritualStepType(step)]} · ${step.source ? ritualSourceLabels[step.source] : ""}`} · ${step.optional ? "Optional" : "Required"} · ${!step.days || step.days.length === 7 ? "Every day" : step.days.map((day) => dayNames[day]?.slice(0, 3)).join(", ")}`}
              </span>
            </span>
            <ChevronRightIcon
              aria-hidden="true"
              className="size-4 shrink-0 text-muted-foreground"
            />
          </Button>
        </DialogTrigger>
        <DialogContent
          showCloseButton={false}
          className="max-h-[calc(100dvh-2rem)] overflow-y-auto sm:max-w-lg"
        >
          <DialogHeader>
            <DialogTitle>Edit Step {index + 1}</DialogTitle>
            <DialogDescription>
              Changes save automatically. Close to return to your routine.
            </DialogDescription>
          </DialogHeader>
          <ResponsiveDialogBody>
            <div className="settings-panel ritual-step-editor">{children}</div>
          </ResponsiveDialogBody>
          <DialogFooter>
            <Button
              variant="destructive"
              disabled={count === 1}
              onClick={() =>
                confirm({
                  title: "Delete step?",
                  description:
                    "This removes the step from this routine. Past ritual entries are kept.",
                  actionLabel: "Delete step",
                  onConfirm: remove,
                })
              }
            >
              Delete
            </Button>
            <DialogClose asChild>
              <Button type="button">Done</Button>
            </DialogClose>
          </DialogFooter>
        </DialogContent>
      </Dialog>
      {confirmation}
    </Reorder.Item>
  );
}

const weekdays = [1, 2, 3, 4, 5];
const weekends = [0, 6];
const dayNames = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];
function StepDays({
  id,
  days,
  onChange,
}: {
  id: string;
  days: number[] | undefined;
  onChange: (days: number[] | undefined) => void;
}) {
  const [custom, setCustom] = useState(false);
  const selected = days?.slice().sort().join(",");
  const mode = custom
    ? "custom"
    : !days || days.length === 7
      ? "daily"
      : selected === weekdays.join(",")
        ? "weekdays"
        : selected === weekends.join(",")
          ? "weekends"
          : "custom";
  return (
    <Field>
      <FieldLabel htmlFor={`${id}-days`}>Include on</FieldLabel>
      <NativeSelect
        id={`${id}-days`}
        value={mode}
        onChange={(event) => {
          const mode = event.target.value;
          setCustom(mode === "custom");
          onChange(
            mode === "daily"
              ? undefined
              : mode === "weekdays"
                ? weekdays
                : mode === "weekends"
                  ? weekends
                  : (days ?? weekdays),
          );
        }}
      >
        <NativeSelectOption value="daily">Every day</NativeSelectOption>
        <NativeSelectOption value="weekdays">Weekdays</NativeSelectOption>
        <NativeSelectOption value="weekends">Weekends</NativeSelectOption>
        <NativeSelectOption value="custom">Custom days</NativeSelectOption>
      </NativeSelect>
      {mode === "custom" ? (
        <fieldset className="flex flex-wrap gap-3" aria-label="Days of the week">
          {[1, 2, 3, 4, 5, 6, 0].map((day) => (
            <Field key={day} orientation="horizontal" className="w-auto">
              <Checkbox
                id={`${id}-day-${day}`}
                checked={days?.includes(day) ?? true}
                disabled={days?.length === 1 && days.includes(day)}
                onCheckedChange={(checked) =>
                  onChange(
                    checked
                      ? [...(days ?? []), day].sort()
                      : days?.filter((value) => value !== day),
                  )
                }
              />
              <FieldLabel htmlFor={`${id}-day-${day}`}>{dayNames[day]}</FieldLabel>
            </Field>
          ))}
        </fieldset>
      ) : null}
    </Field>
  );
}
