import type { AuditEvent } from "@personal-os/api-client";
import { useState } from "react";
import { Pressable, Text, View } from "react-native";
import { formBlock, formRow } from "../../components/forms/form-row";
import { Icon } from "../../components/icons";
import { Screen } from "../../components/screen";
import { dayAndTime } from "../../components/when";
import { useTheme } from "../../theme";
import { useAuth } from "../auth/context";
import { SearchField, Section, State } from "../tasks/ui";
import { useSettingsRefresh, useSettingsResource } from "./data";
import { SettingsViewSwitcher } from "./view-switcher";

/** Deliberately omit before/after payloads: they may contain mail, credentials or private record content. */
const resourceLabels: Record<string, string> = {
  task: "Task",
  task_list: "List",
  task_project: "Project",
  reminder: "Reminder",
  calendar_event: "Calendar event",
  mail_thread: "Email",
  finance_transaction: "Transaction",
  user: "Profile",
  access_token: "Agent token",
  session: "Device session",
  connector: "Connection",
  goal: "Goal",
  motive: "Motive",
  ritual_definition: "Ritual",
  notification_preferences: "Notification policy",
};
function resourceLabel(entityType: string) {
  const words = entityType.replaceAll("_", " ").replaceAll(".", " ");
  return resourceLabels[entityType] ?? words.charAt(0).toUpperCase() + words.slice(1);
}
function actorLabel(actorType: string) {
  return ["human", "user"].includes(actorType)
    ? "You"
    : actorType === "agent"
      ? "Agent"
      : actorType.charAt(0).toUpperCase() + actorType.slice(1);
}
export function activityTitle(action: string, entityType?: string) {
  const verbs: Record<string, string> = {
    create: "created",
    created: "created",
    update: "updated",
    updated: "updated",
    delete: "deleted",
    deleted: "deleted",
    complete: "completed",
    completed: "completed",
    restore: "restored",
    restored: "restored",
    archive: "archived",
    archived: "archived",
    connect: "connected",
    connected: "connected",
    disconnect: "disconnected",
    disconnected: "disconnected",
    revoke: "revoked",
    revoked: "revoked",
    save: "saved",
    saved: "saved",
    pause: "paused",
    paused: "paused",
  };
  const parts = action.split(/[._]/);
  const verb = verbs[parts.at(-1) ?? ""] ?? verbs[parts[0] ?? ""];
  if (entityType) return `${resourceLabel(entityType)} ${verb ?? "activity"}`;
  const words = parts.join(" ");
  return words.charAt(0).toUpperCase() + words.slice(1);
}
// Receipt payloads include private manifests. Only these labels may reach the UI or search.
function disclosureOutcome(entry: AuditEvent) {
  if (entry.entityType !== "disclosure") return null;
  switch (entry.after?.outcome) {
    case "allowed":
      return "Allowed";
    case "denied":
      return "Denied";
    case "failed":
      return "Failed";
    default:
      return "Outcome unknown";
  }
}

function disclosureAction(action: string) {
  switch (action) {
    case "activity.read":
      return "Activity history";
    case "activity.volume":
      return "Activity summary";
    case "finance.balance.export.create":
      return "Balance export";
    case "finance.balance.export.resume":
      return "Resume balance export";
    case "finance.balance.export.retrieve":
      return "Balance download";
    default:
      return "Data access";
  }
}

function eventTitle(entry: AuditEvent) {
  const outcome = disclosureOutcome(entry);
  return outcome
    ? `${disclosureAction(entry.action)} · ${outcome}`
    : activityTitle(entry.action, entry.entityType);
}

export function activityMatches(event: AuditEvent, search: string, actor: string) {
  return (
    (actor === "all" || event.actorType === actor) &&
    `${event.entityType === "disclosure" ? "" : event.action} ${event.entityType} ${event.actorType} ${eventTitle(event)} ${actorLabel(event.actorType)}`
      .toLowerCase()
      .includes(search.trim().toLowerCase())
  );
}
export function ActivitySettingsScreen() {
  const { state, session } = useAuth();
  return state.user ? <Activity key={`${state.user.id}:${session.epoch()}`} /> : null;
}
function eventDetails(event: AuditEvent) {
  const outcome = disclosureOutcome(event);
  if (outcome)
    return [
      ["Action", disclosureAction(event.action)],
      ["Outcome", outcome],
      ["Actor", actorLabel(event.actorType)],
    ];
  return [
    ["Action", event.action],
    ["Resource type", event.entityType],
    ["Actor", event.actorType],
    ["Entity", event.entityId],
    ["Request", event.requestId],
  ];
}

function Activity() {
  const t = useTheme();
  const { state, session } = useAuth();
  const events = useSettingsResource("activity", (api) => api.listActivity(100));
  const { refresh } = useSettingsRefresh(
    [["settings", state.user?.id, session.epoch(), "activity"]],
    [() => events.refetch({ throwOnError: true })],
    "Activity refreshed",
  );
  const [search, setSearch] = useState("");
  const [actor, setActor] = useState("all");
  const [selected, setSelected] = useState<string | null>(null);
  const actors = [...new Set(events.data?.map((event) => event.actorType) ?? [])];
  return (
    <Screen onRefresh={refresh}>
      <Text style={{ color: t.secondary, marginBottom: 16 }}>
        {events.data?.some((event) => event.entityType === "disclosure")
          ? "Account activity"
          : "Recent changes to your account"}{" "}
        · Latest 100 events
      </Text>
      <View style={{ flexDirection: "row", alignItems: "center", gap: 12 }}>
        <Icon name="search" color={t.secondary} />
        <View style={{ flex: 1 }}>
          <SearchField
            accessibilityLabel="Search activity"
            placeholder="Search activity"
            value={search}
            onChangeText={setSearch}
          />
        </View>
      </View>
      <Section>
        <SettingsViewSwitcher
          value={actor}
          options={[
            { value: "all", label: "Everyone" },
            ...actors.map((value) => ({
              value,
              label: ["human", "user"].includes(value)
                ? "You"
                : value === "agent"
                  ? "Agents"
                  : value.charAt(0).toUpperCase() + value.slice(1),
            })),
          ]}
          onChange={setActor}
        />
      </Section>
      {!events.data && <State loading={events.isPending} retry={() => void events.refetch()} />}
      {events.data &&
        events.data.filter((event) => activityMatches(event, search, actor)).length === 0 && (
          <State empty="No matching events in this history." />
        )}
      <Section>
        {events.data
          ?.filter((event) => activityMatches(event, search, actor))
          .map((event) => (
            <View key={event.id}>
              <Pressable
                accessibilityRole="button"
                accessibilityLabel={
                  event.entityType === "disclosure"
                    ? `${eventTitle(event)}, ${actorLabel(event.actorType)}, ${dayAndTime(event.createdAt)}`
                    : undefined
                }
                accessibilityState={{ expanded: selected === event.id }}
                onPress={() => setSelected(selected === event.id ? null : event.id)}
                style={({ pressed }) => [
                  formRow,
                  { alignItems: "flex-start", opacity: pressed ? 0.6 : 1 },
                ]}
              >
                <View style={{ width: 28, paddingTop: 2 }}>
                  <Icon
                    name={
                      event.entityType.includes("task")
                        ? "tasks"
                        : event.entityType.includes("mail")
                          ? "mail"
                          : event.entityType.includes("calendar")
                            ? "calendar"
                            : event.entityType.includes("finance")
                              ? "finances"
                              : "history"
                    }
                    color={t.secondary}
                    size={20}
                  />
                </View>
                <View style={{ flex: 1, gap: 4 }}>
                  <Text style={{ color: t.ink, fontSize: 16 }}>{eventTitle(event)}</Text>
                  <Text style={{ color: t.secondary, fontSize: 13 }}>
                    {actorLabel(event.actorType)} · {resourceLabel(event.entityType)}
                  </Text>
                </View>
                <Text
                  style={{ color: t.secondary, fontSize: 12, maxWidth: "27%", textAlign: "right" }}
                >
                  {new Date(event.createdAt).toLocaleString(undefined, {
                    month: "short",
                    day: "numeric",
                    hour: "numeric",
                    minute: "2-digit",
                  })}
                </Text>
              </Pressable>
              {selected === event.id && (
                <View style={formBlock}>
                  {eventDetails(event).map(([label, value]) => (
                    <View
                      key={label}
                      style={{ flexDirection: "row", alignItems: "center", gap: 16, minHeight: 44 }}
                    >
                      <Text style={{ color: t.ink, fontSize: 15 }}>{label}</Text>
                      <Text
                        selectable
                        style={{ color: t.secondary, textAlign: "right", flex: 1, fontSize: 13 }}
                      >
                        {value || "Not available"}
                      </Text>
                    </View>
                  ))}
                </View>
              )}
            </View>
          ))}
      </Section>
    </Screen>
  );
}
