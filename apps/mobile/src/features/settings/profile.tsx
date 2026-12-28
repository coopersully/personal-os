import type { AccountSetupWorkspace, User } from "@personal-os/domain";
import { updateUserInputSchema } from "@personal-os/domain";
import { router, Stack } from "expo-router";
import { useEffect, useRef, useState } from "react";
import { AppState, Linking, View } from "react-native";
import { actionToast } from "../../components/action-toast";
import { editorDismissOptions } from "../../components/editor-header";
import { FormSave, FormSaveSpace } from "../../components/forms/form-save";
import { showInvalid } from "../../components/forms/show-invalid";
import { useKeepEdits } from "../../components/forms/use-keep-edits";
import { useWorkspaceAccess } from "../../navigation/access";
import { useAuth } from "../auth/context";
import { SearchableChoice } from "../tasks/searchable-choice";
import { Action, confirm, Field, FormBody, Section, ToggleRow } from "../tasks/ui";
import { useSettingsAction, useUserSettings } from "./data";
import { planningTimezoneChoices } from "./planning-timezones";
import { ProfileLocation } from "./profile-location";
import { ProfileTime } from "./profile-time";
export function setupReplayUrl(base: string) {
  const url = new URL(base);
  if (
    url.username ||
    url.password ||
    (url.protocol !== "https:" &&
      !(url.protocol === "http:" && ["localhost", "127.0.0.1", "[::1]"].includes(url.hostname)))
  )
    throw new Error("The setup address is invalid.");
  return new URL("/setup?replay=1", url.origin).toString();
}
export function ProfileSettingsScreen() {
  const { state, session } = useAuth();
  return state.user ? (
    <Profile key={`${state.user.id}:${session.epoch()}`} initial={state.user} />
  ) : null;
}
export function profilePatch(
  initial: User,
  draft: {
    name: string;
    email: string;
    timezone: string;
    start: number;
    end: number;
    location: User["homeLocation"];
  },
) {
  const values = {
    displayName: draft.name.trim(),
    // The account keeps its email in lowercase, so capitals alone are not a change.
    email: draft.email.trim().toLowerCase(),
    planningTimezone: draft.timezone,
    workdayStartMinute: draft.start,
    workdayEndMinute: draft.end,
    homeLocation: draft.location,
  };
  return Object.fromEntries(
    Object.entries(values).filter(
      ([key, value]) => JSON.stringify(value) !== JSON.stringify(initial[key as keyof User]),
    ),
  );
}
function Profile({ initial }: { initial: User }) {
  const { session } = useAuth();
  const access = useWorkspaceAccess();
  const userSettings = useUserSettings();
  const action = useSettingsAction();
  const setupBrowserOpened = useRef(false);
  useEffect(() => {
    const listener = AppState.addEventListener("change", (next) => {
      if (next !== "active" || !setupBrowserOpened.current) return;
      setupBrowserOpened.current = false;
      void action.run(async (api) => {
        const epoch = session.epoch();
        const user = await api.getMe();
        session.acceptUserUpdate(user, epoch);
      }, "Account setup status refreshed");
    });
    return () => listener.remove();
  }, [action.run, session]);
  const [baseline, setBaseline] = useState(initial);
  const [draft, setDraft] = useState({
    name: initial.displayName,
    email: initial.email,
    timezone: initial.planningTimezone,
    start: initial.workdayStartMinute,
    end: initial.workdayEndMinute,
    location: initial.homeLocation,
  });
  const [password, setPassword] = useState("");
  const patch = profilePatch(baseline, draft);
  const movesEmail = "email" in patch;
  const edited = Object.keys(patch).length > 0;
  useKeepEdits(edited && !userSettings.pending);
  const update = <K extends keyof typeof draft>(key: K, value: (typeof draft)[K]) =>
    setDraft((current) => ({ ...current, [key]: value }));
  const timezoneOptions = planningTimezoneChoices(draft.timezone).map((value) => ({
    value,
    label: value.replaceAll("_", " "),
  }));
  const close = () =>
    edited
      ? confirm("Discard changes?", "Your unsaved profile changes will be lost.", () =>
          router.back(),
        )
      : router.back();
  return (
    <View style={{ flex: 1 }}>
      <Stack.Screen
        options={{
          gestureEnabled: false,
          ...editorDismissOptions({
            label: edited ? "Cancel" : "Close",
            disabled: userSettings.pending,
            onPress: close,
          }),
        }}
      />
      <FormBody>
        <Section title="Identity">
          {/* One field: where a first name ends is not ours to guess. */}
          <Field
            label="Name"
            placeholder="Your name"
            value={draft.name}
            onChangeText={(value) => update("name", value)}
            autoComplete="name"
          />
          <Field
            label="Email"
            icon="mail"
            placeholder="you@example.com"
            value={draft.email}
            onChangeText={(value) => update("email", value)}
            keyboardType="email-address"
            autoCapitalize="none"
            autoComplete="email"
          />
          {movesEmail && (
            <Field
              label="Password"
              icon="lock"
              placeholder="Confirms the new email"
              value={password}
              onChangeText={setPassword}
              secureTextEntry
              autoCapitalize="none"
              autoComplete="current-password"
              autoCorrect={false}
            />
          )}
          {!userSettings.user?.emailVerified && (
            <Action
              label="Send verification email"
              disabled={action.pending || draft.email !== baseline.email}
              onPress={() =>
                void action.run((api) => api.resendEmailVerification(), {
                  unseen: "Verification email requested",
                })
              }
            />
          )}
        </Section>
        <Section title="Planning">
          <SearchableChoice
            label="Timezone"
            icon="clock"
            value={draft.timezone}
            options={timezoneOptions}
            onChange={(value) => update("timezone", value)}
          />
          <ProfileTime
            label="Day starts"
            value={draft.start}
            onChange={(value) => update("start", value)}
          />
          <ProfileTime
            label="Day ends"
            value={draft.end}
            end
            onChange={(value) => update("end", value)}
          />
        </Section>
        {access.full && (
          <Section>
            <ProfileLocation
              value={draft.location}
              onChange={(location) =>
                setDraft((current) => ({
                  ...current,
                  location,
                  timezone: location?.timezone ?? current.timezone,
                }))
              }
            />
          </Section>
        )}
        {access.full && (
          <Section title="Workspace setup">
            <Action
              label="View setup experience on the web"
              disabled={action.pending || userSettings.pending}
              onPress={() =>
                confirm(
                  "Open guided setup on the web?",
                  "This opens the existing web setup experience. You may need to sign in there. Return to nohmi to refresh account setup status; opening the browser does not complete setup.",
                  () =>
                    void action.run(async (api) => {
                      const context = await api.getPersonalOsContext();
                      await Linking.openURL(setupReplayUrl(context.links.today));
                      setupBrowserOpened.current = true;
                    }, "Guided setup opened in browser. Return to nohmi to refresh its status."),
                )
              }
            />

            {(["tasks", "mail", "calendar", "finances"] as AccountSetupWorkspace[]).map(
              (workspace) => (
                <ToggleRow
                  key={workspace}
                  icon={workspace}
                  label={workspace.charAt(0).toUpperCase() + workspace.slice(1)}
                  value={userSettings.user?.setup.selectedWorkspaces.includes(workspace) ?? false}
                  disabled={action.pending}
                  onChange={(enabled) =>
                    void action.run(async (api) => {
                      const current = await api.getMe();
                      const selected = current.setup.selectedWorkspaces.filter(
                        (item) => item !== workspace,
                      );
                      if (enabled) selected.push(workspace);
                      const epoch = session.epoch();
                      const user = await api.updateAccountSetup({
                        action: "preferences",
                        selectedWorkspaces: selected,
                      });
                      session.acceptUserUpdate(user, epoch);
                    })
                  }
                />
              ),
            )}
          </Section>
        )}
      </FormBody>
      <FormSaveSpace />
      <FormSave
        disabled={!edited || userSettings.pending}
        onPress={() => {
          const untimed = !Number.isFinite(draft.start)
            ? "Day starts"
            : !Number.isFinite(draft.end) && "Day ends";
          if (untimed) {
            actionToast(`${untimed} needs a time such as 09:00.`).error();
            return;
          }
          if (draft.start >= draft.end) {
            actionToast("Day end must be after day start.").error();
            return;
          }
          const parsed = updateUserInputSchema.safeParse(
            movesEmail ? { ...patch, currentPassword: password } : patch,
          );
          if (!parsed.success) {
            showInvalid(
              parsed.error,
              { displayName: "Name", email: "Email", currentPassword: "Password" },
              "Check your profile fields.",
            );
            return;
          }
          void userSettings.save(parsed.data, "Profile updated").then((result) => {
            if (result.ok) {
              setBaseline(result.value);
              setPassword("");
            }
          });
        }}
      />
    </View>
  );
}
