import {
  type Calendar,
  calendarAutomaticEvidenceKindSchema,
  calendarProfilePreferencesSchema,
  type DomainProfile,
  mailProfilePreferencesSchema,
  type UpsertDomainProfileInput,
  upsertDomainProfileInputSchema,
  type Workspace,
  type WorkspacePreferences,
  type WorkspaceSettings,
  workspacePreferenceSchemas,
} from "@personal-os/domain";
import { useQueryClient } from "@tanstack/react-query";
import { router, Stack, useLocalSearchParams } from "expo-router";
import { useRef, useState } from "react";
import { View } from "react-native";
import { actionToast } from "../../components/action-toast";
import { editorDismissOptions } from "../../components/editor-header";
import { DetailsBody } from "../../components/forms/details-body";
import { FloatingAdd, FormSave, FormSaveSpace } from "../../components/forms/form-save";
import { SectionNote } from "../../components/forms/section-content";
import { useDirtyDismiss } from "../../components/forms/use-dirty-dismiss";
import type { IconName } from "../../components/icons";
import { hasPictures } from "../../components/picture-chrome";
import { inOwnApp } from "../../navigation/app-words";
import { workspaceApp } from "../../navigation/workspace-app";
import { storedLabel as human } from "../../product/labels";
import { useAuth } from "../auth/context";
import { CalendarsPage } from "../calendar/calendars-page";
import { useScreenSender } from "../mail/rules";
import { MailPushSettings } from "../notifications/finance-push-provider";
import { TaskPreferencesScreen } from "../tasks/preferences";
import {
  Action,
  Choice,
  confirm,
  Field,
  FormBody,
  NavigationRow,
  Section,
  State,
  ToggleRow,
} from "../tasks/ui";
import { CalendarWidgetSettings } from "../widgets/calendar-widget-settings";
import { useSettingsAction, useSettingsListPublisher, useSettingsResource } from "./data";
import { FinanceConfigurationSettings, requireCompletedFinanceResult } from "./finance-settings";
import {
  MailRulePreview,
  mailRuleActionsSummary,
  mailRuleConditionSummary,
  useMailRuleDisable,
} from "./mail-rule-preview";
import { canManageNotifications } from "./notification-support";
import { useWorkspacePreferenceQueue } from "./preferences-hook";
import { SettingsActionRow, SettingsDetailRow, SettingsRow } from "./settings-row";
import {
  choiceLabels,
  choices,
  chosenOption,
  labels,
  preferenceIcons,
} from "./workspace-preference-options";

/** Preserve hidden policy fields and the version the human actually reviewed. */
export function guidanceInput(
  profile: DomainProfile,
  objective: string,
  instructions: string,
  preferences = profile.preferences,
): UpsertDomainProfileInput {
  return upsertDomainProfileInputSchema.parse({
    categories: profile.categories,
    domain: profile.domain,
    expectedVersion: profile.version,
    instructions: instructions
      .split("\n")
      .map((line) => line.trim())
      .filter(Boolean),
    objective: objective.trim(),
    preferences,
    sourceContexts: profile.sourceContexts,
    status: profile.status,
    summary: profile.summary,
  });
}
type Issue = NonNullable<
  ReturnType<typeof mailProfilePreferencesSchema.safeParse>["error"]
>["issues"][number];
/** Why a typed number doesn't fit its field. */
const numberProblem = (label: string, issue: Issue) =>
  issue.code === "too_small"
    ? `${label} must be ${issue.minimum} or more.`
    : issue.code === "too_big"
      ? `${label} must be ${issue.maximum} or less.`
      : `Enter a whole number for ${label}.`;
const guidanceNumbers: Record<string, string> = {
  noiseRetentionDays: "Noise retention (days)",
  beforeBufferMinutes: "Before-event buffer (minutes)",
  afterBufferMinutes: "After-event buffer (minutes)",
};
/** What to correct before guidance can be saved. Nothing has been sent yet, so nothing failed. */
function guidanceProblem(
  profile: DomainProfile,
  objective: string,
  preferences: DomainProfile["preferences"],
) {
  if (!objective.trim()) return "Add an objective before saving.";
  const schema =
    profile.domain === "mail"
      ? mailProfilePreferencesSchema
      : calendarProfilePreferencesSchema.partial();
  for (const issue of schema.safeParse(preferences).error?.issues ?? []) {
    const label = guidanceNumbers[String(issue.path[0])];
    if (label) return numberProblem(label, issue);
  }
  return null;
}
const preferenceGroups = [
  { title: "Swipe actions", keys: ["swipeLeft", "swipeRight"] },
  {
    title: "Mail notifications",
    keys: ["notifyNewMail", "notifyAgentReply", "notifySummary"],
    help: "Choose which updates can notify your iPhone.",
  },
  { title: "Text messages", keys: ["decisionTexts"] },
  { title: "Search", keys: ["includeArchivedInSearch"] },
  {
    title: "Mail layout on web and desktop",
    keys: ["mailConversationLayout", "mailListDensity", "mailListWidth"],
    help: "These layout choices apply on web and desktop. The iPhone keeps its native Mail layout.",
  },
  {
    title: "Calendar layout",
    keys: ["calendarView", "showWeekends", "weekStartsOn", "showTasksAndReminders"],
    help: "Calendar view and weekends apply to the web and desktop calendar, not the iPhone agenda. Week start applies on iPhone too: it sets the Calendar week and where This week begins in Spending.",
  },
  {
    title: "Following today on web and desktop",
    keys: ["autoFollowToday", "snapToFollow", "followSnapSensitivity"],
    help: "Following keeps today in view. Snapping returns the web timeline to following when you scroll close to today.",
  },
  { title: "Event defaults on web and desktop", keys: ["defaultEventDurationMinutes"] },
  {
    title: "Spending defaults",
    keys: [
      "financeSpendingBasis",
      "financeSpendingPeriod",
      "financeSpendingIncludePending",
      "financeSpendingIncludeUncategorized",
      "financeSpendingSubtractRefunds",
    ],
    help: "These apply to Spending on iPhone, web and desktop.",
  },
  {
    title: "Budget rollover",
    keys: [
      "financeRolloverFlexible",
      "financeRolloverGoals",
      "financeRolloverSetAsides",
      "financeRolloverLeftover",
      "financeRolloverOverrun",
    ],
    help: "How each month closes. Carried money adds to that line next month. Anything else left over goes to savings or a goal you pick. When a month runs over, the buffer gives way first, then flexible lines, then goals from low to high priority unless you protect them. Bills and set-asides never give way, and nohmi never borrows from next month.",
  },
  {
    title: "Weekly check-in",
    keys: ["financeCheckInDay"],
    help: "Your weekly budget pace starts on this day.",
  },
  {
    title: "Transaction defaults on web and desktop",
    keys: ["financeManualVisibility", "financeTransactionGroup"],
  },
  {
    title: "Finance layout",
    keys: ["financeSpendingView", "financeSpendingGrouping", "financeTransactionView"],
    help: "Spending view applies on iPhone, where bubbles opens as the list. Grouping and transaction layout apply on web and desktop.",
  },
];
function WorkspacePreferencesEditor({ initial }: { initial: WorkspaceSettings }) {
  const action = useSettingsAction();
  const cache = useQueryClient();
  const { state, session } = useAuth();
  const owner = state.user?.id;
  const epoch = session.epoch();
  const scope = useRef({ owner, epoch });
  scope.current = { owner, epoch };
  const edits = useRef<Record<string, number>>({});
  const saving = useRef(false);
  const [draft, setDraft] = useState<Record<string, unknown>>({ ...initial.preferences });
  const queue = useWorkspacePreferenceQueue(initial);
  const [failed, setFailed] = useState(queue.blocked);
  const [recovery, setRecovery] = useState(0);
  const save = (key: string, value: unknown) => saveAll({ [key]: value });
  const saveAll = (changes: Record<string, unknown>) => {
    // Native picker events can already be queued when the control becomes disabled.
    // Reject before optimism so the displayed value always remains retryable.
    if (saving.current) {
      actionToast("Your previous choice is still saving. Choose again when it finishes.").error();
      return;
    }
    saving.current = true;
    for (const key of Object.keys(changes)) edits.current[key] = (edits.current[key] ?? 0) + 1;
    const submittedEdits = { ...edits.current };
    const isCurrentScope = () =>
      scope.current.owner === owner && scope.current.epoch === epoch && session.epoch() === epoch;
    setDraft((current) => ({ ...current, ...changes }));
    void action
      .run(async () => {
        try {
          const candidate: Record<string, unknown> = workspacePreferenceSchemas[
            initial.workspace
          ].parse({
            ...queue.current.preferences,
            ...changes,
          });
          const next = await queue.save(
            Object.fromEntries(
              Object.keys(changes).map((key) => [key, candidate[key]]),
            ) as Partial<WorkspacePreferences>,
          );
          if (!isCurrentScope()) return next;
          const queryKey = ["settings", owner, epoch, `workspace-${initial.workspace}`];
          // A pre-write read must not overwrite the accepted server response later.
          await cache.cancelQueries({ queryKey, exact: true });
          if (!isCurrentScope()) return next;
          const accepted = cache.setQueryData<WorkspaceSettings>(queryKey, (current) =>
            current && current.revision > next.revision ? current : next,
          );
          if (accepted) {
            setDraft((current) => {
              const reconciled: Record<string, unknown> = { ...accepted.preferences };
              for (const field of Object.keys(current)) {
                if ((edits.current[field] ?? 0) > (submittedEdits[field] ?? 0)) {
                  reconciled[field] = current[field];
                }
              }
              return reconciled;
            });
          }
          // Spending starts its weeks on the same day.
          if ("weekStartsOn" in changes)
            void cache.invalidateQueries({ queryKey: ["finances", owner, "spending-preferences"] });
          await cache.invalidateQueries({ queryKey: [initial.workspace] });
          return next;
        } catch (error) {
          setFailed(true);
          throw error;
        }
      })
      .finally(() => {
        saving.current = false;
      });
  };
  const reload = () =>
    confirm(
      "Reload preferences?",
      "Your unsaved choice will be replaced by current server settings. Review them before changing anything again.",
      () =>
        void action.run(async (api) => {
          const next = await api.getWorkspaceSettings(initial.workspace);
          queue.recover(next);
          setDraft({ ...next.preferences });
          setFailed(false);
          setRecovery((current) => current + 1);
        }),
    );
  const control = (key: string) => {
    const label = labels[key] ?? key;
    const value = draft[key];
    const disabled = action.pending || queue.pending || failed || queue.blocked;
    if (key === "financeRolloverLeftover")
      return (
        <LeftoverChoice
          key={key}
          label={label}
          leftover={String(value)}
          goalId={(draft.financeRolloverLeftoverGoalId as string | null | undefined) ?? null}
          disabled={disabled}
          onChange={(changes) => saveAll(changes)}
        />
      );
    if (typeof value === "boolean")
      return (
        <ToggleRow
          key={key}
          icon={preferenceIcons[key]}
          label={label}
          value={value}
          disabled={disabled}
          onChange={(next) => save(key, next)}
        />
      );
    if (choices[key])
      return (
        <Choice
          key={key}
          icon={preferenceIcons[key]}
          label={label}
          value={chosenOption(key, String(value))}
          disabled={disabled || (key === "followSnapSensitivity" && !draft.snapToFollow)}
          options={choices[key].map((value) => ({
            value,
            label:
              key.startsWith("swipe") && value === "unread"
                ? "Read / unread"
                : key === "mailConversationLayout"
                  ? value === "split"
                    ? "Split view"
                    : "Single column"
                  : (choiceLabels[value] ?? human(value)),
          }))}
          onChange={(next) => save(key, next)}
        />
      );
    return (
      <NumberPreference
        key={`${key}-${recovery}`}
        icon={preferenceIcons[key]}
        label={label}
        value={Number(value)}
        disabled={disabled}
        onSave={(next) => {
          // A number that doesn't fit is a typo to correct, not a save that failed.
          const issue = workspacePreferenceSchemas[initial.workspace]
            .safeParse({ ...queue.current.preferences, [key]: next })
            .error?.issues.find(({ path }) => path[0] === key);
          if (!issue) return save(key, next);
          actionToast(numberProblem(label, issue)).error();
        }}
      />
    );
  };
  return (
    <>
      {preferenceGroups.map((group) => {
        const keys = group.keys.filter((key) => key in draft);
        return keys.length > 0 ? (
          <Section key={group.title} title={group.title}>
            {group.help && <SectionNote>{group.help}</SectionNote>}
            {keys.map(control)}
          </Section>
        ) : null;
      })}
      {(failed || queue.blocked) && (
        <Section>
          <Action
            label="Reload and review preferences"
            onPress={reload}
            disabled={action.pending || queue.pending}
          />
        </Section>
      )}
    </>
  );
}

/**
 * Where leftover goes: savings, or one of the person's active goals. A goal that's no longer
 * active stays listed so the person sees why leftover is going to savings for now.
 */
function LeftoverChoice({
  label,
  leftover,
  goalId,
  disabled,
  onChange,
}: {
  label: string;
  leftover: string;
  goalId: string | null;
  disabled: boolean;
  onChange: (changes: Record<string, unknown>) => void;
}) {
  const goals = useSettingsResource("finance-goals", async (api) =>
    requireCompletedFinanceResult(await api.listFinanceGoals()),
  );
  const active = (goals.data ?? []).filter((goal) => goal.status === "active");
  const value = leftover === "goal" && goalId ? goalId : "savings";
  const missing = value !== "savings" && !active.some((goal) => goal.id === value);
  if (!goals.data && (goals.isPending || goals.isError))
    return (
      <State
        resource="goals"
        loading={goals.isPending}
        retry={goals.isError ? () => void goals.refetch() : undefined}
      />
    );
  return (
    <Choice
      label={label}
      icon="wallet"
      value={value}
      disabled={disabled}
      options={[
        { value: "savings", label: "Savings" },
        ...(missing ? [{ value, label: "A goal that’s gone · savings for now" }] : []),
        ...active.map((goal) => ({ value: goal.id, label: goal.name })),
      ]}
      onChange={(next) =>
        onChange(
          next === "savings"
            ? { financeRolloverLeftover: "savings", financeRolloverLeftoverGoalId: null }
            : { financeRolloverLeftover: "goal", financeRolloverLeftoverGoalId: next },
        )
      }
    />
  );
}

function NumberPreference({
  label,
  icon,
  value,
  disabled,
  onSave,
}: {
  label: string;
  value: number;
  disabled: boolean;
  onSave: (value: number) => void;
  icon?: IconName;
}) {
  const [text, setText] = useState(String(value));
  return (
    <Field
      label={label}
      icon={icon}
      value={text}
      editable={!disabled}
      keyboardType="number-pad"
      onChangeText={setText}
      onEndEditing={() => {
        if (text !== String(value)) onSave(Number(text));
      }}
    />
  );
}
function GuidanceEditor({ initial }: { initial: DomainProfile }) {
  const action = useSettingsAction();
  const cache = useQueryClient();
  const [baseline, setBaseline] = useState(initial);
  const [objective, setObjective] = useState(initial.objective);
  const [instructions, setInstructions] = useState(initial.instructions.join("\n"));
  const [preferences, setPreferences] = useState(initial.preferences);
  const calendarSources = useSettingsResource(
    "calendar-sources",
    (api) => api.listCalendars(),
    initial.domain === "calendar",
  );
  const dirty =
    objective !== baseline.objective ||
    instructions !== baseline.instructions.join("\n") ||
    JSON.stringify(preferences) !== JSON.stringify(baseline.preferences);
  const allowDismiss = useDirtyDismiss(dirty, action.pending);
  const close = () =>
    dirty
      ? confirm(
          "Discard guidance changes?",
          "Your unsaved guidance will be lost.",
          () => {
            allowDismiss();
            router.back();
          },
          true,
        )
      : router.back();
  const save = () => {
    const problem = guidanceProblem(baseline, objective, preferences);
    if (problem) {
      actionToast(problem).error();
      return;
    }
    confirm(
      inOwnApp(baseline.domain, "Save guidance?", "Save workspace guidance?"),
      guidanceConfirmation(baseline, preferences),
      () => {
        if (
          baseline.domain === "calendar" &&
          preferences.defaultCalendarId !== baseline.preferences.defaultCalendarId &&
          !calendarSources.data?.some(
            (calendar) =>
              calendar.id === preferences.defaultCalendarId &&
              calendar.isWritable &&
              baseline.sourceContexts.some((source) => source.sourceId === calendar.id),
          )
        ) {
          actionToast("Choose a writable calendar from the configured guidance sources.").error();
          return;
        }
        void action.run(async (api) => {
          const next = await api.upsertDomainProfile(
            guidanceInput(
              baseline,
              objective,
              instructions,
              validateGuidancePreferences(baseline, preferences),
            ),
          );
          setBaseline(next);
          setPreferences(next.preferences);
          setObjective(next.objective);
          setInstructions(next.instructions.join("\n"));
          await cache.invalidateQueries({ queryKey: ["settings"] });
          await cache.invalidateQueries({ queryKey: ["assistant-setup-status"] });
          return next;
        }, "Guidance saved");
      },
    );
  };
  return (
    <View style={{ flex: 1 }}>
      <FormBody>
        <Section title="Agent guidance">
          <Stack.Screen
            options={{
              gestureEnabled: !dirty,
              ...editorDismissOptions({
                label: dirty ? "Cancel" : "Back",
                onPress: close,
                disabled: action.pending,
              }),
            }}
          />
          <SectionNote>
            Version {baseline.version} · {baseline.status}
          </SectionNote>
          <Field
            label="Objective"
            value={objective}
            onChangeText={setObjective}
            multiline
            maxLength={1000}
            editable={!action.pending}
            placeholder={`What should this ${inOwnApp(initial.domain, "app", "workspace")} help you achieve?`}
          />
          <Field
            label="Instructions (one per line)"
            value={instructions}
            onChangeText={setInstructions}
            multiline
            editable={!action.pending}
            placeholder="Keep suggestions focused on my priorities"
          />
          {baseline.domain === "mail" && (
            <>
              <Choice
                label="Inbox style"
                icon="inbox"
                value={String(preferences.inboxStyle ?? "conservative")}
                options={["signal_only", "balanced", "conservative", "custom"].map((value) => ({
                  value,
                  label: human(value),
                }))}
                onChange={(inboxStyle) => setPreferences({ ...preferences, inboxStyle })}
                disabled={action.pending}
              />
              <Choice
                label="Important email"
                icon="mail"
                value={String(preferences.importantEmailHandling ?? "inbox_and_attention")}
                options={["inbox_only", "inbox_and_attention"].map((value) => ({
                  value,
                  label: human(value),
                }))}
                onChange={(importantEmailHandling) =>
                  setPreferences({ ...preferences, importantEmailHandling })
                }
                disabled={action.pending}
              />
              <Choice
                label="Noise handling"
                icon="mail"
                value={String(preferences.noiseDisposition ?? "review_only")}
                options={["review_only", "archive_after_days", "trash_after_days"].map((value) => ({
                  value,
                  label: human(value),
                }))}
                onChange={(noiseDisposition) =>
                  setPreferences({
                    ...preferences,
                    noiseDisposition,
                    noiseRetentionDays:
                      noiseDisposition === "review_only"
                        ? null
                        : (preferences.noiseRetentionDays ?? 30),
                  })
                }
                disabled={action.pending}
              />
              {preferences.noiseDisposition !== "review_only" && (
                <Field
                  label="Noise retention (days)"
                  icon="clock"
                  value={String(preferences.noiseRetentionDays ?? 30)}
                  keyboardType="number-pad"
                  editable={!action.pending}
                  onChangeText={(value) =>
                    setPreferences({ ...preferences, noiseRetentionDays: Number(value) })
                  }
                />
              )}
            </>
          )}
          {baseline.domain === "calendar" && (
            <>
              {calendarSources.data ? (
                <Choice
                  label="Default calendar"
                  icon="calendar"
                  value={String(preferences.defaultCalendarId ?? "")}
                  disabled={action.pending}
                  options={[
                    ...(!calendarSources.data.some(
                      (calendar) =>
                        calendar.id === preferences.defaultCalendarId &&
                        calendar.isWritable &&
                        baseline.sourceContexts.some((source) => source.sourceId === calendar.id),
                    ) && preferences.defaultCalendarId
                      ? [
                          {
                            value: String(preferences.defaultCalendarId),
                            label: "Current calendar unavailable — choose a writable source",
                          },
                        ]
                      : []),
                    ...calendarSources.data
                      .filter(
                        (calendar) =>
                          calendar.isWritable &&
                          baseline.sourceContexts.some((source) => source.sourceId === calendar.id),
                      )
                      .map((calendar) => ({
                        value: calendar.id,
                        label: `${calendar.name}${calendar.source ? ` · ${calendar.source.accountLabel}` : ""}`,
                      })),
                  ]}
                  onChange={(defaultCalendarId) =>
                    setPreferences({ ...preferences, defaultCalendarId })
                  }
                />
              ) : (
                <State
                  resource="calendar sources"
                  loading={calendarSources.isPending}
                  retry={calendarSources.isError ? () => void calendarSources.refetch() : undefined}
                />
              )}
              <ToggleRow
                label="Create events automatically"
                icon="calendar"
                value={preferences.automaticEventCreation === true}
                disabled={action.pending}
                onChange={(automaticEventCreation) =>
                  setPreferences({ ...preferences, automaticEventCreation })
                }
              />
              {calendarAutomaticEvidenceKindSchema.options.map((evidence) => (
                <ToggleRow
                  key={evidence}
                  label={`Allow evidence: ${human(evidence)}`}
                  value={
                    Array.isArray(preferences.automaticEventEvidence) &&
                    preferences.automaticEventEvidence.includes(evidence)
                  }
                  disabled={action.pending}
                  onChange={(enabled) => {
                    const current = Array.isArray(preferences.automaticEventEvidence)
                      ? preferences.automaticEventEvidence
                      : [];
                    setPreferences({
                      ...preferences,
                      automaticEventEvidence: enabled
                        ? [...current, evidence]
                        : current.filter((value) => value !== evidence),
                    });
                  }}
                />
              ))}

              <Field
                label="Before-event buffer (minutes)"
                icon="clock"
                value={String(preferences.beforeBufferMinutes ?? 0)}
                keyboardType="number-pad"
                editable={!action.pending}
                onChangeText={(value) =>
                  setPreferences({ ...preferences, beforeBufferMinutes: Number(value) })
                }
              />
              <Field
                label="After-event buffer (minutes)"
                icon="clock"
                value={String(preferences.afterBufferMinutes ?? 0)}
                keyboardType="number-pad"
                editable={!action.pending}
                onChangeText={(value) =>
                  setPreferences({ ...preferences, afterBufferMinutes: Number(value) })
                }
              />
              <Choice
                label="Busy-block privacy"
                pair
                icon="calendar"
                value={String(preferences.busyBlockPrivacy ?? "busy")}
                options={["busy", "details"].map((value) => ({ value, label: human(value) }))}
                onChange={(busyBlockPrivacy) =>
                  setPreferences({ ...preferences, busyBlockPrivacy })
                }
                disabled={action.pending}
              />
            </>
          )}
          <Action
            label="Reload guidance"
            disabled={action.pending}
            onPress={() =>
              confirm(
                "Reload guidance?",
                "Replace your draft with current server guidance, then review it before saving.",
                () =>
                  void action.run(async (api) => {
                    const next = await api.getDomainProfile(baseline.domain);
                    if (!next) throw new Error("Guidance is no longer available.");
                    setBaseline(next);
                    setPreferences(next.preferences);
                    setObjective(next.objective);
                    setInstructions(next.instructions.join("\n"));
                  }),
              )
            }
          />
        </Section>
      </FormBody>
      <FormSave footer disabled={!dirty || action.pending} onPress={save} />
    </View>
  );
}

function WorkspaceSettingsScreen({ workspace }: { workspace: Exclude<Workspace, "tasks"> }) {
  // Only installed devices have notification settings.
  const notifies = canManageNotifications();
  const settings = useSettingsResource(`workspace-${workspace}`, (api) =>
    api.getWorkspaceSettings(workspace),
  );
  const guidance = useSettingsResource(`guidance-${workspace}`, (api) =>
    api.getDomainProfile(workspace),
  );
  return (
    <View style={{ flex: 1 }}>
      <FormBody>
        {workspace === "mail" && !workspaceApp && <MailPushSettings />}
        {settings.data ? (
          <WorkspacePreferencesEditor key={workspace} initial={settings.data} />
        ) : (
          <State
            resource={inOwnApp(workspace, "settings", `${workspace} settings`)}
            loading={settings.isPending}
            retry={settings.isError ? () => void settings.refetch() : undefined}
          />
        )}
        {workspace === "finances" && <FinanceConfigurationSettings />}
        {workspace === "mail" && (
          <>
            <Section title={inOwnApp("mail", "Agent", "Mail agent")}>
              <SettingsRow
                icon="agent"
                label="Triage preferences"
                onPress={() =>
                  router.push({ pathname: "/mail/managed", params: { view: "setup" } })
                }
              />
            </Section>
            <MailRules />
            <ScreenedSenders />
          </>
        )}
        {workspace === "calendar" && (
          <>
            {!workspaceApp && <CalendarWidgetSettings />}
            {!hasPictures && <CalendarSources />}
          </>
        )}
        <Section title="Agent guidance">
          {guidance.data ? (
            <NavigationRow
              label={inOwnApp(workspace, "Guidance", "Workspace guidance")}
              icon="agent"
              onPress={() =>
                router.push({ pathname: "/settings/guidance", params: { domain: workspace } })
              }
            />
          ) : (
            <State
              resource={inOwnApp(workspace, "guidance", `${workspace} guidance`)}
              loading={guidance.isPending}
              retry={guidance.isError ? () => void guidance.refetch() : undefined}
              empty={inOwnApp(
                workspace,
                "No agent guidance has been configured yet.",
                "No agent guidance has been configured for this workspace.",
              )}
            />
          )}
          {!guidance.isPending && !guidance.isError && !guidance.data && (
            <NavigationRow
              label="Open agent setup"
              icon="agent"
              onPress={() => router.push("/settings/agents")}
            />
          )}
        </Section>
        {(notifies || workspace !== "finances") && (
          <Section title="Related settings">
            {notifies && (
              <NavigationRow
                label="Notifications"
                icon="notification"
                onPress={() => router.push("/settings/notifications")}
              />
            )}
            {workspace !== "finances" && (
              <NavigationRow
                label="Connections"
                icon="disconnected"
                onPress={() => router.push("/settings/connections")}
              />
            )}
          </Section>
        )}
      </FormBody>
      {workspace === "calendar" && !hasPictures && (
        <>
          <FormSaveSpace always />
          <FloatingAdd
            workspace="calendar"
            label="Add calendar"
            onPress={() => router.push("/settings/calendar/new")}
          />
        </>
      )}
    </View>
  );
}
export function MailSettingsScreen() {
  const { state, session } = useAuth();
  return <WorkspaceSettingsScreen key={`${state.user?.id}-${session.epoch()}`} workspace="mail" />;
}
export function CalendarSettingsScreen() {
  const { state, session } = useAuth();
  const key = `${state.user?.id}-${session.epoch()}`;
  return hasPictures ? (
    <CalendarsPage key={key} />
  ) : (
    <WorkspaceSettingsScreen key={key} workspace="calendar" />
  );
}
/** What the iPhone's Calendars page leaves out: preferences, widgets and guidance. */
export function CalendarPreferencesScreen() {
  const { state, session } = useAuth();
  return (
    <WorkspaceSettingsScreen key={`${state.user?.id}-${session.epoch()}`} workspace="calendar" />
  );
}
export function FinanceSettingsScreen() {
  const { state, session } = useAuth();
  return (
    <WorkspaceSettingsScreen key={`${state.user?.id}-${session.epoch()}`} workspace="finances" />
  );
}

export function validateGuidancePreferences(
  profile: DomainProfile,
  preferences: DomainProfile["preferences"],
) {
  if (profile.domain === "mail") return mailProfilePreferencesSchema.parse(preferences);
  if (profile.domain === "calendar")
    (profile.status === "draft"
      ? calendarProfilePreferencesSchema.partial()
      : calendarProfilePreferencesSchema
    ).parse(preferences);
  return preferences;
}
/** Senders answered on the new-sender card. Either answer can be reversed here. */
function ScreenedSenders() {
  const senders = useSettingsResource("mail-screened-senders", (api) =>
    api.listScreenedMailSenders(),
  );
  const screen = useScreenSender();
  return (
    <Section title="New senders">
      {senders.data?.map((sender) => (
        <SettingsActionRow
          key={sender.address}
          icon={sender.decision === "blocked" ? "cancel" : "check"}
          label={`${sender.decision === "blocked" ? "Let in" : "Screen out"} ${sender.address}`}
          onPress={() =>
            void screen(
              sender.address,
              sender.decision === "blocked" ? "allowed" : "blocked",
              sender.decision,
            )
          }
        />
      ))}
      {!senders.data && (
        <State
          resource="Mail senders"
          loading={senders.isPending}
          retry={senders.isError ? () => void senders.refetch() : undefined}
        />
      )}
      {senders.data?.length === 0 && (
        <State empty="Senders you let in or screen out from the inbox appear here." />
      )}
    </Section>
  );
}
function MailRules() {
  const rules = useSettingsResource("mail-rules", (api) => api.listMailRules());
  return (
    <Section title="Mail rules">
      {rules.data?.map((rule) => (
        <SettingsRow
          key={rule.id}
          icon="mail"
          label={rule.name}
          value={`${rule.enabled ? "On" : "Off"} · ${human(rule.policy)}`}
          onPress={() => router.push({ pathname: "/settings/mail/rule", params: { id: rule.id } })}
        />
      ))}
      {!rules.data && (
        <State
          resource="Mail rules"
          loading={rules.isPending}
          retry={rules.isError ? () => void rules.refetch() : undefined}
        />
      )}
      {rules.data?.length === 0 && <State empty="No Mail rules." />}
      <SettingsActionRow
        icon="add"
        label="Add rule"
        onPress={() => router.push("/settings/mail/rule-new")}
      />
    </Section>
  );
}
export function MailRuleSettingsScreen() {
  const { id } = useLocalSearchParams<{ id?: string | string[] }>();
  return <MailRuleSettings id={typeof id === "string" ? id : undefined} />;
}
/** One mail rule; the browser's canonical Settings page names the rule itself. */
export function MailRuleSettings({ id }: { id: string | undefined }) {
  const { state, session } = useAuth();
  return <MailRuleDetails key={`${state.user?.id}:${session.epoch()}:${String(id)}`} id={id} />;
}
function MailRuleDetails({ id }: { id: string | undefined }) {
  const rules = useSettingsResource("mail-rules", (api) => api.listMailRules());
  const action = useMailRuleDisable();
  useDirtyDismiss(false, action.pending);
  const rule = id ? rules.data?.find((candidate) => candidate.id === id) : undefined;
  return (
    <DetailsBody refreshScope={["settings"]}>
      <Stack.Screen options={{ title: rule?.name ?? "Mail rule" }} />
      {rule ? (
        <>
          <Section title="Rule">
            <SettingsDetailRow label="Name" value={rule.name} icon="mail" />
            <SettingsDetailRow label="Status" value={rule.enabled ? "Enabled" : "Disabled"} />
            <SettingsDetailRow label="Policy" value={human(rule.policy)} />
            <SettingsDetailRow label="When" value={mailRuleConditionSummary(rule.condition)} />
            <SettingsDetailRow label="Then" value={mailRuleActionsSummary(rule.actions)} />
          </Section>
          <MailRulePreview rule={rule} />
          {rule.enabled && (
            <Section>
              <SettingsActionRow
                icon="cancel"
                label={`Disable ${rule.name}`}
                disabled={action.pending}
                onPress={() =>
                  confirm(
                    "Disable Mail rule?",
                    `${rule.name} will stop applying to new mail.`,
                    () => void action.disable(rule),
                  )
                }
              />
            </Section>
          )}
        </>
      ) : (
        <State
          resource="Mail rules"
          loading={rules.isPending}
          retry={rules.isError ? () => void rules.refetch() : undefined}
          empty="This Mail rule is no longer available."
        />
      )}
    </DetailsBody>
  );
}
function CalendarSources() {
  const calendars = useSettingsResource("calendar-sources", (api) => api.listCalendars());
  return (
    <Section title="Calendar sources">
      {calendars.data?.map((calendar) => (
        <SettingsRow
          key={calendar.id}
          icon="calendar"
          label={calendar.name}
          value={`${calendar.isSelected ? "Shown" : "Hidden"} · ${calendar.source?.accountLabel ?? human(calendar.provider)}`}
          onPress={() =>
            router.push({ pathname: "/settings/calendar/source", params: { id: calendar.id } })
          }
        />
      ))}
      {!calendars.data && (
        <State
          resource="calendars"
          loading={calendars.isPending}
          retry={calendars.isError ? () => void calendars.refetch() : undefined}
        />
      )}
      {calendars.data?.length === 0 && <State empty="No calendars connected." />}
    </Section>
  );
}
export function CalendarSourceSettingsScreen() {
  const { state, session } = useAuth();
  const { id } = useLocalSearchParams<{ id?: string | string[] }>();
  return (
    <CalendarSourceDetails
      key={`${state.user?.id}:${session.epoch()}:${String(id)}`}
      id={typeof id === "string" ? id : undefined}
    />
  );
}
function CalendarSourceDetails({ id }: { id: string | undefined }) {
  const calendars = useSettingsResource("calendar-sources", (api) => api.listCalendars());
  const action = useSettingsAction();
  const publish = useSettingsListPublisher<Calendar>("calendar-sources");
  const cache = useQueryClient();
  useDirtyDismiss(false, action.pending);
  const calendar = id ? calendars.data?.find((candidate) => candidate.id === id) : undefined;
  return (
    <DetailsBody refreshScope={["settings"]}>
      <Stack.Screen options={{ title: calendar?.name ?? "Calendar source" }} />
      {calendar ? (
        <>
          <Section title="Calendar">
            <SettingsDetailRow label="Name" value={calendar.name} icon="calendar" />
            <SettingsDetailRow
              label="Source"
              value={calendar.source?.accountLabel ?? human(calendar.provider)}
            />
            <SettingsDetailRow
              label="Access"
              value={calendar.isWritable ? "Writable" : "Read only"}
            />
            <ToggleRow
              label={`Show ${calendar.name}`}
              value={calendar.isSelected}
              disabled={action.pending}
              onChange={(selected) =>
                void action.run(async (api) => {
                  const accepted = await api.setCalendarSelected(calendar.id, selected);
                  if (
                    await publish((records) =>
                      records.map((current) => (current.id === calendar.id ? accepted : current)),
                    )
                  )
                    await cache.invalidateQueries({ queryKey: ["calendar"] });
                })
              }
            />
          </Section>
          {calendar.provider === "local" && (
            <Section>
              <SettingsActionRow
                icon="trash"
                label={`Delete ${calendar.name}`}
                destructive
                disabled={action.pending}
                onPress={() =>
                  confirm(
                    `Delete ${calendar.name}?`,
                    "This permanently deletes this local calendar and its events. Any guidance using this source will need to be reviewed.",
                    () =>
                      void action.run(async (api) => {
                        await api.deleteCalendar(calendar.id);
                        if (
                          await publish((records) =>
                            records.filter((current) => current.id !== calendar.id),
                          )
                        ) {
                          await cache.invalidateQueries({ queryKey: ["calendar"] });
                          router.back();
                        }
                      }, "Calendar deleted"),
                    true,
                  )
                }
              />
            </Section>
          )}
        </>
      ) : (
        <State
          resource="calendar details"
          loading={calendars.isPending}
          retry={calendars.isError ? () => void calendars.refetch() : undefined}
          empty="This calendar is no longer available."
        />
      )}
    </DetailsBody>
  );
}

export function TaskSettingsScreen() {
  const { state, session } = useAuth();
  return <TaskSettings key={`${state.user?.id}-${session.epoch()}`} />;
}
function TaskSettings() {
  const guidance = useSettingsResource("guidance-tasks", (api) => api.getDomainProfile("tasks"));
  return (
    <TaskPreferencesScreen
      relatedSettings={
        <Section title={inOwnApp("tasks", "Agent guidance", "Workspace guidance")}>
          {guidance.data ? (
            <SettingsRow
              icon="agent"
              label={inOwnApp("tasks", "Guidance", "Workspace guidance")}
              onPress={() =>
                router.push({ pathname: "/settings/guidance", params: { domain: "tasks" } })
              }
            />
          ) : guidance.isError || guidance.isPending ? (
            <State
              resource="task guidance"
              loading={guidance.isPending}
              retry={guidance.isError ? () => void guidance.refetch() : undefined}
            />
          ) : (
            <SettingsRow
              icon="agent"
              label={inOwnApp("tasks", "Set up guidance", "Set up workspace guidance")}
              onPress={() => router.push("/settings/agents")}
            />
          )}
        </Section>
      }
    />
  );
}

export function guidanceConfirmation(
  profile: DomainProfile,
  preferences: DomainProfile["preferences"],
) {
  let message = `Agents will use this ${inOwnApp(profile.domain, "guidance", "workspace guidance")}. Existing scopes and explicit approval boundaries still apply.`;
  if (
    profile.domain === "mail" &&
    (preferences.noiseDisposition !== profile.preferences.noiseDisposition ||
      preferences.noiseRetentionDays !== profile.preferences.noiseRetentionDays)
  )
    message += ` Noise handling becomes ${preferences.noiseDisposition === "trash_after_days" ? "trash" : preferences.noiseDisposition === "archive_after_days" ? "archive" : "review only"}${preferences.noiseDisposition !== "review_only" ? ` after ${preferences.noiseRetentionDays} days` : ""}. This can change what happens to future Mail noise.`;
  if (
    profile.domain === "calendar" &&
    preferences.automaticEventCreation !== profile.preferences.automaticEventCreation
  )
    message += preferences.automaticEventCreation
      ? " Automatic event creation will be enabled for the selected evidence types."
      : " Automatic event creation will be disabled.";
  return message;
}

export function GuidanceSettingsScreen() {
  const { state, session } = useAuth();
  const { domain } = useLocalSearchParams<{ domain: string }>();
  return <GuidanceLoader key={`${state.user?.id}-${session.epoch()}-${domain}`} domain={domain} />;
}
function GuidanceLoader({ domain }: { domain: string }) {
  const valid = ["tasks", "mail", "calendar", "finances"].includes(domain);
  const profile = useSettingsResource(
    `guidance-${domain}`,
    (api) => api.getDomainProfile(domain as Workspace),
    valid,
  );
  if (!profile.data)
    return (
      <State
        resource="guidance"
        loading={profile.isPending && valid}
        retry={profile.isError ? () => void profile.refetch() : undefined}
        empty={
          workspaceApp
            ? "No guidance is configured yet."
            : "No guidance is configured for this workspace."
        }
      />
    );
  return <GuidanceEditor initial={profile.data} />;
}
