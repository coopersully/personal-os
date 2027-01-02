import type { NotificationPreferences, NotificationStatus } from "@personal-os/domain";
import { defaultNotificationPreferences, notificationPreferencesSchema } from "@personal-os/domain";
import { router, Stack } from "expo-router";
import { useEffect, useState } from "react";
import { View } from "react-native";
import { editorDismissOptions } from "../../components/editor-header";
import { DetailsBody } from "../../components/forms/details-body";
import { FormSave, FormSaveSpace } from "../../components/forms/form-save";
import { SectionNote } from "../../components/forms/section-content";
import { showInvalid } from "../../components/forms/show-invalid";
import { useDirtyDismiss } from "../../components/forms/use-dirty-dismiss";
import { useWorkspaceAccess } from "../../navigation/access";
import { wordLabel } from "../../presentation-words";
import { useAuth } from "../auth/context";
import { DecisionAlertSettings, MorningBriefingSettings } from "../briefing/morning-settings";
import { NotificationSettings } from "../notifications/provider";
import { WorkspaceAlertRows } from "../notifications/workspace-alerts";
import { Choice, confirm, Field, FormBody, Section, State, ToggleRow } from "../tasks/ui";
import { useSettingsAction, useSettingsResource } from "./data";
import { TextPreview } from "./previews";
import { ProfileTime } from "./profile-time";
import { SettingsActionRow as Action, SettingsDetailRow, SettingsRow } from "./settings-row";
export function NotificationsSettingsScreen() {
  const { state, session } = useAuth();
  return state.user ? <Notifications key={`${state.user.id}:${session.epoch()}`} /> : null;
}
function policySummary(status: NotificationStatus, scope: "global" | "finances") {
  const saved = status.preferences.find((row) => row.scope === scope);
  if (scope === "finances" && !saved) return "Same as the rest";
  const preferences = saved?.preferences ?? defaultNotificationPreferences;
  return `${preferences.enabled ? "On" : "Off"} · ${preferences.quietMode === "any_time" ? "Any time" : "Quiet hours"}`;
}
function Notifications() {
  const access = useWorkspaceAccess();
  const status = useSettingsResource(
    "notification-policy",
    (api) => api.getNotificationStatus(),
    access.full,
  );
  // The rest covers Today and text messages, which speak for every workspace.
  if (!access.full)
    return (
      <FormBody>
        <Stack.Screen options={{ title: "Notifications" }} />
        <NotificationSettings />
        <WorkspaceAlertRows />
      </FormBody>
    );
  return (
    <DetailsBody refreshScope={["settings", "today"]}>
      <Stack.Screen options={{ title: "Notifications" }} />
      <NotificationSettings />
      <WorkspaceAlertRows />
      <MorningBriefingSettings />
      <DecisionAlertSettings />
      <Section title="Quiet hours and texts">
        <SettingsRow
          label="Texts and alerts"
          icon="mail"
          value={status.data ? policySummary(status.data, "global") : ""}
          onPress={() => router.push("/settings/notifications/global")}
        />
        <SettingsRow
          label="Only Finances"
          icon="finances"
          value={status.data ? policySummary(status.data, "finances") : ""}
          onPress={() => router.push("/settings/notifications/finances")}
        />
        <SettingsRow
          label="Texting"
          icon="mail"
          value="Your number"
          onPress={() => router.push("/settings/texting")}
        />
      </Section>
      {!status.data && <State loading={status.isPending} retry={() => void status.refetch()} />}
    </DetailsBody>
  );
}
/** A minute of the day as the time pickers on this page show it. */
const clock = (minute: number) =>
  new Intl.DateTimeFormat(undefined, {
    hour: "numeric",
    minute: "2-digit",
    timeZone: "UTC",
  }).format(Date.UTC(2000, 0, 1, 0, minute));
export function GlobalNotificationPolicyScreen() {
  return <PolicyScreen scope="global" />;
}
export function FinanceNotificationPolicyScreen() {
  return <PolicyScreen scope="finances" />;
}
function PolicyScreen({ scope }: { scope: "global" | "finances" }) {
  const { state, session } = useAuth();
  return state.user ? (
    <PolicyPage key={`${state.user.id}:${session.epoch()}:${scope}`} scope={scope} />
  ) : null;
}
function PolicyPage({ scope }: { scope: "global" | "finances" }) {
  const status = useSettingsResource("notification-policy", (api) => api.getNotificationStatus());
  if (!status.data)
    return (
      <FormBody>
        <Stack.Screen
          options={{ title: scope === "global" ? "Texts and alerts" : "Finances texts and alerts" }}
        />
        <State loading={status.isPending} retry={() => void status.refetch()} />
      </FormBody>
    );
  return (
    <NotificationPolicy scope={scope} initial={status.data} refresh={() => status.refetch()} />
  );
}
function NotificationPolicy({
  scope,
  initial,
  refresh,
}: {
  scope: "global" | "finances";
  initial: NotificationStatus;
  refresh: () => Promise<unknown>;
}) {
  const action = useSettingsAction();
  const saved = initial.preferences.find((row) => row.scope === scope);
  const global =
    initial.preferences.find((row) => row.scope === "global")?.preferences ??
    defaultNotificationPreferences;
  const [needsReview, setNeedsReview] = useState(false);
  const [revision, setRevision] = useState(saved?.revision ?? null);
  const [baseline, setBaseline] = useState(saved?.preferences ?? global);
  const [draft, setDraft] = useState<NotificationPreferences>(baseline);
  const [reminder, setReminder] = useState(
    draft.reminderDays === null ? "" : String(draft.reminderDays),
  );
  const changed = JSON.stringify(draft) !== JSON.stringify(baseline);
  useDirtyDismiss(changed, action.pending);
  useEffect(() => {
    if (scope === "finances" && revision === null && !changed && global !== baseline) {
      setBaseline(global);
      setDraft(global);
      setReminder(global.reminderDays === null ? "" : String(global.reminderDays));
    }
  }, [scope, revision, changed, global, baseline]);
  const update = <K extends keyof NotificationPreferences>(
    key: K,
    value: NotificationPreferences[K],
  ) => setDraft((current) => ({ ...current, [key]: value }));
  const savePolicy = () => {
    const parsed = notificationPreferencesSchema.safeParse(draft);
    if (!parsed.success) {
      showInvalid(parsed.error, { reminderDays: "After (days)" }, "Check these settings.");
      return;
    }
    void action
      .run(
        (api) =>
          api.saveNotificationPreferences(scope, {
            expectedRevision: revision,
            preferences: parsed.data,
          }),
        "Text settings saved",
      )
      .then((result) => {
        if (result.ok) {
          setRevision(result.value.revision);
          setBaseline(result.value.preferences);
          setDraft(result.value.preferences);
          void refresh();
        } else setNeedsReview(true);
      });
  };
  return (
    <View style={{ flex: 1 }}>
      <Stack.Screen
        options={{
          title: scope === "global" ? "Texts and alerts" : "Finances texts and alerts",
          ...editorDismissOptions({
            label: changed ? "Cancel" : "Close",
            disabled: action.pending,
            onPress: () => router.back(),
          }),
        }}
      />
      <FormBody>
        {/* Delivery is worth a row only while texts can't go out. */}
        {initial.capability !== "available" && (
          <Section title="Delivery">
            <SettingsDetailRow
              label="Texts can’t be sent"
              value={initial.reason ? wordLabel(initial.reason) : ""}
              attention
            />
          </Section>
        )}
        <Section>
          <ToggleRow
            label="Allow texts and alerts"
            value={draft.enabled}
            disabled={action.pending}
            onChange={(value) => update("enabled", value)}
          />
          <ToggleRow
            label="Quiet hours"
            icon="moon"
            value={draft.quietMode === "window"}
            disabled={action.pending}
            onChange={(value) => update("quietMode", value ? "window" : "any_time")}
          />
          {draft.quietMode === "window" && (
            <>
              <ProfileTime
                disabled={action.pending}
                label="From"
                value={draft.quietStartMinute}
                onChange={(value) => update("quietStartMinute", value)}
              />
              <ProfileTime
                disabled={action.pending}
                label="Until"
                value={draft.quietEndMinute}
                onChange={(value) => update("quietEndMinute", value)}
              />
            </>
          )}
          <ToggleRow
            label="Remind me again"
            icon="history"
            value={draft.reminderDays !== null}
            disabled={action.pending}
            onChange={(value) => {
              update("reminderDays", value ? 7 : null);
              setReminder(value ? "7" : "");
            }}
          />
          {draft.reminderDays !== null && (
            <Field
              label="After (days)"
              icon="calendar"
              value={reminder}
              placeholder="7"
              keyboardType="number-pad"
              editable={!action.pending}
              onChangeText={(value) => {
                setReminder(value);
                update("reminderDays", /^\d+$/.test(value) ? Number(value) : Number.NaN);
              }}
            />
          )}
          <TextPreview detail={draft.detail} />
          <Choice
            label="Detail"
            pair
            icon="mail"
            value={draft.detail}
            disabled={action.pending}
            options={[
              { value: "minimal", label: "Less" },
              { value: "context", label: "More" },
            ]}
            onChange={(value) => update("detail", value as NotificationPreferences["detail"])}
          />
          {needsReview && (
            <Action
              label={"Load the latest settings"}
              disabled={action.pending}
              onPress={() => {
                void action
                  .run((api) => api.getNotificationStatus(), "Latest settings loaded")
                  .then((result) => {
                    if (!result.ok) return;
                    const latest = result.value.preferences.find((row) => row.scope === scope);
                    const inherited =
                      result.value.preferences.find((row) => row.scope === "global")?.preferences ??
                      defaultNotificationPreferences;
                    const preferences = latest?.preferences ?? inherited;
                    const localChanges = Object.fromEntries(
                      Object.entries(draft).filter(
                        ([key, value]) => value !== baseline[key as keyof NotificationPreferences],
                      ),
                    );
                    const retained = { ...preferences, ...localChanges };
                    const describe = (value: NotificationPreferences) =>
                      `Texts and alerts: ${value.enabled ? "On" : "Off"}\nQuiet hours: ${value.quietMode === "any_time" ? "Any time" : `${clock(value.quietStartMinute)}–${clock(value.quietEndMinute)}`}\nRemind me again: ${value.reminderDays === null ? "Off" : `after ${value.reminderDays} days`}\nDetail: ${value.detail === "context" ? "More" : "Less"}`;
                    confirm(
                      "These settings changed elsewhere",
                      `Saved now:\n${describe(preferences)}\n\nYours:\n${describe(retained)}\n\nKeep yours, then save?`,
                      () => {
                        setRevision(latest?.revision ?? null);
                        setBaseline(preferences);
                        setDraft(retained);
                        setReminder(
                          retained.reminderDays === null ? "" : String(retained.reminderDays),
                        );
                        setNeedsReview(false);
                      },
                    );
                  });
              }}
            />
          )}
          {scope === "finances" && revision !== null && (
            <Action
              label="Use the same as the rest"
              disabled={action.pending || needsReview}
              onPress={() =>
                confirm(
                  "Use the same as the rest?",
                  "Your choices for Finances will be removed.",
                  () =>
                    void action
                      .run(
                        (api) =>
                          api.resetFinanceNotificationPreferences({ expectedRevision: revision }),
                        "Finances now matches the rest",
                      )
                      .then((result) => {
                        if (result.ok) {
                          setRevision(null);
                          setBaseline(global);
                          setDraft(global);
                          setReminder(
                            global.reminderDays === null ? "" : String(global.reminderDays),
                          );
                          void refresh();
                        } else setNeedsReview(true);
                      }),
                )
              }
            />
          )}
          {scope === "finances" && revision === null && (
            <SectionNote>Same as the rest until you change something.</SectionNote>
          )}
          {changed && (
            <Action
              label="Discard changes"
              disabled={action.pending}
              onPress={() =>
                confirm("Discard changes?", "What you changed here will be lost.", () => {
                  setDraft(baseline);
                  setReminder(baseline.reminderDays === null ? "" : String(baseline.reminderDays));
                })
              }
            />
          )}
        </Section>
      </FormBody>
      <FormSaveSpace />
      <FormSave
        label="Save policy"
        disabled={!changed || action.pending || needsReview}
        onPress={savePolicy}
      />
    </View>
  );
}
