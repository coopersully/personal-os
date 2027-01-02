import type {
  AllWorkspaceAlerts,
  WorkspaceAlerts,
  WorkspaceAlertsUpdate,
} from "@personal-os/domain";
import { eventAlertMinutes, workspaceAppNames, workspaceAppSchema } from "@personal-os/domain";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { router, Stack, useLocalSearchParams } from "expo-router";
import { actionToast } from "../../components/action-toast";
import { DetailsBody } from "../../components/forms/details-body";
import { EnumChoice } from "../../components/forms/enum-choice";
import { Section, ToggleRow } from "../../components/forms/form-rows";
import { useWorkspaceAccess } from "../../navigation/access";
import { routeParam } from "../../navigation/route-param";
import { type WorkspaceApp, workspaceApp } from "../../navigation/workspace-app";
import { useAuth } from "../auth/context";
import { SettingsRow } from "../settings/settings-row";
import { errorMessage } from "../tasks/data";
import { State } from "../tasks/ui";
import { alertChoicesChanged } from "./events";
import { useOwnApps } from "./own-apps";

const names: Record<WorkspaceApp, string> = {
  mail: "Mail",
  tasks: "Tasks",
  calendar: "Calendar",
  finances: "Finances",
  notes: "Notes",
};
const paces = [
  { value: "soon", label: "As they come", detail: "At most once an hour" },
  { value: "daily", label: "Once a day" },
  { value: "off", label: "Never" },
] as const;
const never = "never";
const times = [
  { value: never, label: "Never" },
  ...eventAlertMinutes.map((minutes) => ({
    value: String(minutes),
    label:
      minutes === 0
        ? "When it starts"
        : minutes === 60
          ? "1 hour before"
          : `${minutes} minutes before`,
  })),
];

function useKey() {
  const { state, session } = useAuth();
  return ["settings", state.user?.id, session.epoch(), "workspace-alerts"] as const;
}
function useWorkspaceAlerts() {
  const { state, session } = useAuth();
  return useQuery({
    queryKey: useKey(),
    queryFn: () => session.api().getWorkspaceAlerts(),
    enabled: !!state.user,
    retry: false,
  });
}
/** Each choice saves as it is made. It shows at once, and only a failure says anything. */
function useChange(workspace: WorkspaceApp) {
  const { session } = useAuth();
  const client = useQueryClient();
  const queryKey = useKey();
  const show = (choices: Partial<WorkspaceAlerts>) =>
    client.setQueryData<AllWorkspaceAlerts>(
      queryKey,
      (saved) =>
        saved && {
          workspaces: {
            ...saved.workspaces,
            [workspace]: { ...saved.workspaces[workspace], ...choices },
          },
        },
    );
  return useMutation({
    mutationFn: (input: WorkspaceAlertsUpdate) =>
      session.api().updateWorkspaceAlerts(workspace, input),
    // One after another, so a quick second tap can't be overtaken by the first.
    scope: { id: `workspace-alerts-${workspace}` },
    onMutate: async (input) => {
      await client.cancelQueries({ queryKey, exact: true });
      show(input as Partial<WorkspaceAlerts>);
    },
    onSuccess: alertChoicesChanged,
    onError: (error) => {
      void client.invalidateQueries({ queryKey, exact: true });
      actionToast("Couldn’t save").error(errorMessage(error));
    },
  }).mutate;
}

/** Every choice about one workspace's alerts. */
function Choices({ workspace, saved }: { workspace: WorkspaceApp; saved: WorkspaceAlerts }) {
  const change = useChange(workspace);
  const ownCalendar = !!useOwnApps()?.includes("calendar");
  // Only noCalendar says that an event is about to start.
  const events = workspace === "calendar" && (workspaceApp === "calendar" || ownCalendar);
  return (
    <>
      <Section title="Alerts">
        {events && (
          <EnumChoice
            label="Before an event"
            icon="calendar"
            value={saved.eventMinutes === null ? never : String(saved.eventMinutes)}
            options={times}
            onChange={(value) => change({ eventMinutes: value === never ? null : Number(value) })}
          />
        )}
        <EnumChoice
          label="New decisions"
          icon="check"
          value={saved.decisions}
          options={paces}
          onChange={(value) => {
            const pace = paces.find((option) => option.value === value);
            if (pace) change({ decisions: pace.value });
          }}
        />
        {workspace === "finances" && (
          <>
            <ToggleRow
              label="Agent replies"
              icon="comment"
              value={saved.replies}
              onChange={(replies) => change({ replies })}
            />
            <ToggleRow
              label="Finished bookkeeping"
              icon="history"
              value={saved.updates}
              onChange={(updates) => change({ updates })}
            />
          </>
        )}
        <ToggleRow
          label="Sound"
          icon="notification"
          value={saved.sound}
          onChange={(sound) => change({ sound })}
        />
      </Section>
      <Section title="App icon">
        <ToggleRow
          label="Count waiting decisions"
          icon="grid"
          value={saved.badge}
          onChange={(badge) => change({ badge })}
        />
      </Section>
    </>
  );
}

/** The choices inside another page, such as a workspace app's own Settings. */
export function WorkspaceAlertChoices({ workspace }: { workspace: WorkspaceApp }) {
  const alerts = useWorkspaceAlerts();
  const saved = alerts.data?.workspaces[workspace];
  if (saved) return <Choices workspace={workspace} saved={saved} />;
  return (
    <State
      resource="alerts"
      loading={alerts.isPending}
      retry={alerts.isError ? () => void alerts.refetch() : undefined}
    />
  );
}

export function WorkspaceAlertsScreen() {
  const asked = workspaceAppSchema.safeParse(
    routeParam(useLocalSearchParams<{ workspace?: string | string[] }>().workspace),
  );
  const workspace = asked.success ? asked.data : null;
  return (
    <DetailsBody refreshScope={["settings"]}>
      <Stack.Screen
        options={{
          title:
            !workspace || workspace === workspaceApp
              ? "Notifications"
              : `${names[workspace]} notifications`,
        }}
      />
      {workspace ? (
        <WorkspaceAlertChoices workspace={workspace} />
      ) : (
        <State resource="alerts" empty="These notifications are no longer available." />
      )}
    </DetailsBody>
  );
}

function summary({ badge, decisions }: WorkspaceAlerts) {
  const pace = { soon: "As they come", daily: "Once a day", off: "No alerts" }[decisions];
  return badge ? pace : `${pace}, no count`;
}
/** nohmi's list: a page of choices for each workspace this account opens. */
export function WorkspaceAlertRows() {
  const access = useWorkspaceAccess();
  const alerts = useWorkspaceAlerts();
  const own = useOwnApps() ?? [];
  const shown = workspaceAppSchema.options.filter((workspace) =>
    workspace === "notes" ? access.full : access.includes(workspace),
  );
  return (
    <Section title="Each workspace">
      {shown.map((workspace) => {
        const saved = alerts.data?.workspaces[workspace];
        return (
          <SettingsRow
            key={workspace}
            label={own.includes(workspace) ? workspaceAppNames[workspace] : names[workspace]}
            icon={workspace === "notes" ? "note" : workspace}
            value={saved ? summary(saved) : ""}
            onPress={() =>
              router.push({
                pathname: "/settings/notifications/alerts",
                params: { workspace },
              })
            }
          />
        );
      })}
      {alerts.isError && (
        <State resource="alerts" loading={false} retry={() => void alerts.refetch()} />
      )}
    </Section>
  );
}
