import { isRoutineActivity } from "@personal-os/domain";
import { useQueryClient } from "@tanstack/react-query";
import { type Href, router, Stack } from "expo-router";
import { type ReactNode, useRef, useState } from "react";
import { ScrollView } from "react-native";
import { actionToast } from "../../components/action-toast";
import { editorActionsOptions } from "../../components/editor-header";
import { RowTile, rowTone } from "../../components/forms/row-look";
import { useWorkspaceAccess } from "../../navigation/access";
import { useTheme } from "../../theme";
import { useAuth } from "../auth/context";
import { handledRows } from "../briefing/handled";
import { openGlancePath } from "../briefing/live-data";
import { RecapSheet } from "../mail/recap-sheet";
import {
  PageChip,
  PageRow,
  pageSide,
  RowButton,
  RowGroup,
  SectionTitle,
} from "../tasks/page-parts";
import {
  type ActivityGroup,
  agentNames,
  areaNames,
  clockTime,
  daySection,
  groupActivity,
  type UpkeepAgent,
} from "./agent-activity";
import { type SettingsApi, useSettingsResource } from "./data";
import { useAgentOverview } from "./overview-data";
import { Initials } from "./phone-home";
import { LoadState, PageNote, PhonePage } from "./phone-page";

type Filter = "all" | "agents" | "you";
const filters: { value: Filter; label: string }[] = [
  { value: "all", label: "What changed" },
  { value: "agents", label: "Agents" },
  { value: "you", label: "You" },
];
/** A row on this page, whatever it came from. `trailing` is there only when it really works. */
type Entry = {
  id: string;
  at: string;
  you: boolean;
  area: ActivityGroup["area"];
  title: string;
  detail: string;
  trailing?: ReactNode;
  onPress?: () => void;
  /** Shows the person's initial: they sorted it by hand, or no workspace owns it. */
  initial?: boolean;
};
const areaTile = {
  mail: "mail",
  tasks: "tasks",
  calendar: "calendar",
  finances: "finances",
  notes: "note",
  memory: "memory",
  other: "history",
} as const;
const fullLog = "/settings/activity-log" as Href;

export function PhoneActivityScreen() {
  const { state, session } = useAuth();
  return state.user ? <Activity key={`${state.user.id}:${session.epoch()}`} /> : null;
}

/** What changed, newest day first. Work an agent did can be taken back where nohmi can undo it. */
function Activity() {
  const t = useTheme();
  const access = useWorkspaceAccess();
  const { state } = useAuth();
  const client = useQueryClient();
  const [filter, setFilter] = useState<Filter>("all");
  const [recapOpen, setRecapOpen] = useState(false);
  // Each side is asked for on its own: a busy agent can fill the newest hundred by itself.
  const actor = filter === "all" ? undefined : filter === "you" ? "user" : "agent";
  const events = useSettingsResource(`activity-changes-${filter}`, (api) =>
    api.listActivityPage({ actor, changes: true, limit: 100 }),
  );
  const volume = useSettingsResource("activity-volume", (api) => api.getActivityVolume(1));
  const tasks = useSettingsResource(
    "activity-tasks",
    (api) => api.listTasksAgentItems(),
    access.full,
  );
  const calendar = useSettingsResource(
    "activity-calendar",
    (api) => api.listCalendarAgentEvents(),
    access.full,
  );
  const recap = useSettingsResource("activity-mail", (api) => api.getMailRecap(), access.full);
  const overview = useAgentOverview();

  // One Undo at a time per row.
  const undoing = useRef(new Set<string>());
  const [pending, setPending] = useState<ReadonlySet<string>>(() => new Set());
  const undo = async (id: string, done: string, revert: () => Promise<unknown>) => {
    if (undoing.current.has(id)) return;
    undoing.current.add(id);
    setPending(new Set(undoing.current));
    const toast = actionToast("Undoing…").loading();
    try {
      await revert();
      actionToast(done).success({ id: toast });
    } catch {
      actionToast("Couldn’t undo").error({
        id: toast,
        description: "It may have changed. Refresh and try again.",
      });
    } finally {
      undoing.current.delete(id);
      setPending(new Set(undoing.current));
      for (const root of ["settings", "tasks-agent", "calendar", "today", "tasks"])
        void client.invalidateQueries({ queryKey: [root] });
    }
  };
  const { session } = useAuth();
  const undoButton = (
    id: string,
    name: string,
    done: string,
    revert: (api: SettingsApi) => Promise<unknown>,
  ) => (
    <RowButton
      label="Undo"
      accessibilityLabel={name}
      disabled={pending.has(id)}
      onPress={() => void undo(id, done, () => revert(session.api()))}
    />
  );

  const now = new Date();
  const zone = Intl.DateTimeFormat().resolvedOptions().timeZone;
  const { closed, added } = handledRows(
    calendar.data?.events ?? [],
    tasks.data?.items ?? [],
    now,
    zone,
  );
  const counts = recap.data?.counts;
  const mail = counts ? counts.filed + counts.archived + counts.snoozed + counts.drafted : 0;
  const sortedAt = overview.data?.agents.find(({ agent }) => agent === "mail")?.lastRunAt;
  const today = daySection(now.toISOString(), now);
  // Rows with an Undo of their own replace the plain record of the same change.
  const shown = new Set([
    ...closed.map(({ taskId }) => taskId),
    ...added.map(({ eventId }) => eventId),
  ]);
  const plain = (events.data?.events ?? []).filter(
    (event) =>
      !isRoutineActivity(event.action) &&
      (event.actorType === "user" ||
        (!shown.has(event.entityId) &&
          !(mail && /^mail/.test(event.action) && daySection(event.createdAt, now) === today))),
  );
  const entries: Entry[] = [
    ...closed.map((item) => ({
      id: item.id,
      at: item.createdAt,
      you: false,
      area: "tasks" as const,
      title: `Closed “${item.title}”`,
      detail: item.evidence?.summary ?? item.reason ?? "Tasks",
      trailing: undoButton(item.id, `Undo closing ${item.title}`, `Reopened ${item.title}`, (api) =>
        api.undoTasksAgentItem(item.id),
      ),
      ...(item.taskId && {
        onPress: () => openGlancePath(`/tasks?task=${encodeURIComponent(item.taskId ?? "")}`),
      }),
    })),
    ...added.map((event) => ({
      id: event.id,
      at: event.createdAt,
      you: false,
      area: "calendar" as const,
      title: `Added “${event.title}”`,
      detail: new Date(event.startsAt).toLocaleString("en-US", {
        weekday: "short",
        month: "short",
        day: "numeric",
        hour: "numeric",
        minute: "2-digit",
      }),
      trailing: undoButton(
        event.id,
        `Undo adding ${event.title}`,
        `Removed ${event.title}`,
        (api) => api.undoCalendarAgentEvent(event.id),
      ),
      ...(event.eventId && {
        onPress: () => openGlancePath(`/calendar?event=${encodeURIComponent(event.eventId ?? "")}`),
      }),
    })),
    ...(mail
      ? [
          {
            id: "mail-recap",
            at: sortedAt ?? now.toISOString(),
            you: false,
            area: "mail" as const,
            title: mail === 1 ? "1 email sorted" : `${mail} emails sorted`,
            detail: sortedAt ? `Mail · ${clockTime(sortedAt, now)}` : "Mail",
            trailing: (
              <RowButton
                label="See"
                accessibilityLabel="See sorted emails"
                onPress={() => setRecapOpen(true)}
              />
            ),
          },
        ]
      : []),
    ...failedRuns(overview.data, now),
    ...groupActivity(plain).map((group) => ({
      ...group,
      initial: group.byHand || (group.you && group.area === "other"),
      detail: `${group.area === "other" ? (group.you ? "You" : "Agent") : areaNames[group.area]} · ${clockTime(group.at, now)}`,
      onPress: () => router.push(fullLog),
    })),
  ]
    .filter(({ you }) => filter === "all" || (filter === "you") === you)
    // The recap covers all of today, so its row stays with today's.
    .sort((a, b) => Date.parse(b.at) - Date.parse(a.at));
  const sections = new Map<string, Entry[]>();
  for (const entry of entries) {
    const title = entry.id === "mail-recap" ? today : daySection(entry.at, now);
    sections.set(title, [...(sections.get(title) ?? []), entry]);
  }
  const routine = (volume.data?.groups ?? [])
    .filter(({ action }) => isRoutineActivity(action))
    .reduce((sum, { count }) => sum + count, 0);
  return (
    <PhonePage refreshScope={["settings"]}>
      <Stack.Screen
        options={{
          title: "Activity",
          ...editorActionsOptions(
            "More",
            [
              {
                id: "log",
                label: "Full log",
                icon: "history",
                onPress: () => router.push(fullLog),
              },
              {
                id: "agents",
                label: "Agents",
                icon: "bolt",
                onPress: () => router.push("/settings/agents"),
              },
            ],
            t,
          ),
        }}
      />
      <ScrollView
        horizontal
        showsHorizontalScrollIndicator={false}
        style={{ marginHorizontal: -pageSide, flexGrow: 0 }}
        contentContainerStyle={{ gap: 8, paddingHorizontal: pageSide }}
      >
        {filters.map(({ value, label }) => (
          <PageChip
            key={value}
            label={label}
            on={filter === value}
            onPress={() => setFilter(value)}
          />
        ))}
      </ScrollView>
      {!events.data && <LoadState query={events} label="Loading activity" />}
      {events.data && !entries.length && (
        <PageNote
          text={
            filter === "you"
              ? "You haven’t changed anything lately."
              : "Nothing has changed lately."
          }
        />
      )}
      {events.data &&
        [...sections].map(([title, rows]) => (
          <Day key={title} title={title} rows={rows} name={state.user?.displayName ?? ""} />
        ))}
      {events.data && filter !== "you" && routine > 0 && (
        <RowGroup>
          <PageRow
            leading={<RowTile icon="refresh" color={rowTone.gray} />}
            title={routine === 1 ? "1 routine sync" : `${routine.toLocaleString()} routine syncs`}
            detail="Nothing for you to check"
            trailing={
              <RowButton
                label="Show"
                accessibilityLabel="Show routine syncs"
                onPress={() => router.push(fullLog)}
              />
            }
          />
        </RowGroup>
      )}
      {recapOpen && (
        <RecapSheet
          close={() => setRecapOpen(false)}
          open={(threadId) => {
            setRecapOpen(false);
            openGlancePath(`/mail?thread=${encodeURIComponent(threadId)}`);
          }}
        />
      )}
    </PhonePage>
  );
}

/** Runs that failed, and whether the same agent has finished one since. */
export function failedRuns(
  overview: ReturnType<typeof useAgentOverview>["data"],
  now: Date,
): Entry[] {
  return (overview?.runs ?? []).flatMap((run) => {
    if (!run.failed) return [];
    const next = overview?.runs.find((later) => later.agent === run.agent && later.at > run.at);
    return [
      {
        id: run.id,
        at: run.at,
        you: false,
        area: run.agent === "coordinator" ? ("other" as const) : (run.agent as UpkeepAgent),
        title: `${agentNames[run.agent]} didn’t finish a run`,
        detail: !next
          ? "It tries again next time"
          : `Ran again at ${clockTime(next.at, now)}${next.failed ? "" : ", all good"}`,
        onPress: () => router.push(`/settings/agents/upkeep?agent=${run.agent}` as Href),
      },
    ];
  });
}

function Day({ title, rows, name }: { title: string; rows: readonly Entry[]; name: string }) {
  const t = useTheme();
  return (
    <>
      <SectionTitle title={title} />
      <RowGroup>
        {rows.map((row) => (
          <PageRow
            key={row.id}
            leading={
              row.initial ? (
                <Initials name={name} />
              ) : (
                <RowTile
                  icon={areaTile[row.area]}
                  color={
                    row.area === "other"
                      ? rowTone.gray
                      : row.area === "memory"
                        ? rowTone.memory
                        : t[row.area]
                  }
                />
              )
            }
            title={row.title}
            detail={row.detail}
            trailing={row.trailing}
            onPress={row.onPress}
          />
        ))}
      </RowGroup>
    </>
  );
}
