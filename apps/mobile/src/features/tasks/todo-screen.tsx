import type { TaskWorkspaceItem, TrackedHabit } from "@personal-os/domain";
import { router } from "expo-router";
import { useState } from "react";
import { summaryArtHeight } from "../../components/picture";
import { picturePalette } from "../../components/picture-palette";
import { PictureScreen } from "../../components/picture-screen";
import { onSky, usePictureSummary } from "../../components/picture-summary";
import { useTheme, workspaceColor } from "../../theme";
import { useLooks } from "../appearance/data";
import { lookIcon, recordLook } from "../appearance/record-icon";
import { formatClock } from "../calendar/logic";
import { useShownTimeZone } from "../calendar/shown-zone";
import { progressAction } from "../progress/data";
import { useSharedProjectNames } from "../sharing/data";
import {
  actWithUndo,
  isOpen,
  itemKey,
  useTaskAction,
  useTaskApi,
  useTaskResources,
  useTaskSearch,
} from "./data";
import { useHabitMenu } from "./habit-actions";
import { useHabitLog, useHabits } from "./habit-data";
import { habitProgress, habitToday } from "./habit-logic";
import { habitsLeft } from "./habits-left";
import { useItemActions } from "./item-actions";
import { listTint } from "./list-presentation";
import { OlderPlans } from "./older-plans";
import { CheckCircle, PageRow, Patch, RowButton, RowGroup, SectionTitle } from "./page-parts";
import { todayPicture } from "./picture-logic";
import { useTaskCompletion } from "./task-completion";
import { TasksDecisions } from "./task-decisions";
import { TaskListScreen } from "./task-list";
import { useDoneToday, useTodayItems } from "./today-data";
import { todayRow } from "./today-items";
import { archHeight, TodayArch } from "./today-picture";
import { State } from "./ui";

/** Opens an item where all of it can be changed. */
export const openItem = (item: TaskWorkspaceItem) =>
  router.push({
    pathname: "/task-editor",
    params: { id: item.record.id, kind: item.kind, readOnly: item.readOnly ? "1" : "0" },
  });

/** Completes a task through its shared contract; a reminder and a reopened task have plain Undo. */
export function useCompleteItem(origin: Parameters<typeof useTaskCompletion>[0]["origin"]) {
  const api = useTaskApi();
  const action = useTaskAction();
  const completion = useTaskCompletion({ origin });
  return {
    pending: action.pending || completion.pending,
    complete: (item: TaskWorkspaceItem) => {
      const open = isOpen(item);
      if (open && item.kind === "task") void completion.complete(item.record);
      else
        void action.run(
          "Updating…",
          () => actWithUndo(api, item, open ? "complete" : "reopen"),
          undefined,
          undefined,
          () => ({ message: open ? "Completed" : "Reopened" }),
          (receipt) => receipt.undo(),
        );
    },
  };
}

/** To-do on iPhone: the day as an arch, then what is left of it. */
export function TodoScreen() {
  const t = useTheme();
  const { search } = useTaskSearch();
  const { query, day, today, older } = useTodayItems();
  const done = useDoneToday(true);
  const habits = useHabits({ optional: true });
  const { lists, projects } = useTaskResources();
  const shared = useSharedProjectNames();
  const { complete, pending } = useCompleteItem({ view: "tasks" });
  const itemActions = useItemActions(complete, pending);
  const clockZone = useShownTimeZone();
  const [sorting, setSorting] = useState(false);
  const failed = query.isError && !query.data;
  const picture = todayPicture({
    open: query.data ? today.length : null,
    done,
    failed,
    next: today[0],
  });
  const left = habitsLeft(habits.data?.habits ?? []);
  const [next] = today;
  // With no task to open there is nothing to cover, and a count that couldn’t be read stays in sight.
  const covers = !!next && done !== null;
  const waiting = "waiting" in picture;
  const searching = !!search.trim();
  const summary = usePictureSummary({
    workspace: "tasks",
    words:
      failed || waiting || searching || !covers
        ? null
        : {
            id: day.date,
            title: picture.title,
            line: picture.detail,
            time: formatClock(new Date(query.dataUpdatedAt).toISOString(), clockZone),
            action: { label: "Open task", onPress: () => openItem(next) },
          },
    menu: [
      {
        id: "arrange",
        label: "Select, sort and filter",
        icon: "views",
        onPress: () =>
          router.push({ pathname: "/task-browser", params: { title: "To-do", view: "today" } }),
      },
      progressAction("tasks"),
    ],
  });
  if (searching)
    return <TaskListScreen title="To-do" scope={{ view: "today", sort: "auto", status: "open" }} />;
  const sky = summary.words || waiting ? undefined : onSky(picture.title, picture.detail);
  const name = (rows: { id: string; name: string }[] | undefined, id: string | null | undefined) =>
    rows?.find((row) => row.id === id)?.name;
  return (
    <PictureScreen
      refreshScope={["tasks"]}
      summary={summary}
      picture={{
        palette: picturePalette[picture.sky],
        title: "To-do",
        detail: sky,
        artHeight: archHeight,
        tuck: sky ? undefined : archHeight - summaryArtHeight,
        art: picture.arch && <TodayArch {...picture.arch} />,
        artLabel:
          picture.arch?.done == null
            ? undefined
            : `${picture.arch.done} of ${picture.arch.total} done`,
      }}
    >
      {!query.data && (
        <State loading={query.isPending} retry={failed ? () => void query.refetch() : undefined} />
      )}
      <TasksDecisions />
      {today.length > 0 && (
        <RowGroup>
          {today.map((item) => {
            const task = item.kind === "task" ? item.record : null;
            const { detail, value } = todayRow(item, day, {
              list: name(lists.data, task?.listId),
              project:
                name(projects.data, task?.projectId) ??
                (task?.projectId ? shared.get(task.projectId) : undefined),
            });
            return (
              <PageRow
                key={itemKey(item)}
                title={item.record.title}
                detail={detail}
                value={value}
                accessibilityLabel={`Open ${item.kind}: ${item.record.title}`}
                accessibilityValue={[detail, value].filter(Boolean).join(", ")}
                onPress={() => openItem(item)}
                {...itemActions(item)}
                check={
                  <CheckCircle
                    label={`Complete ${item.record.title}`}
                    checked={false}
                    disabled={pending || item.readOnly}
                    onPress={() => complete(item)}
                  />
                }
              />
            );
          })}
        </RowGroup>
      )}
      {left.length > 0 && (
        <RowGroup>
          {left.map((habit) => (
            <HabitDue key={habit.id} habit={habit} />
          ))}
        </RowGroup>
      )}
      {older.length > 0 && (
        <>
          <SectionTitle title="From before" />
          <RowGroup>
            <PageRow
              title={older.length === 1 ? "1 older plan" : `${older.length} older plans`}
              detail="Today, Later or Done, in one go"
              value="Sort"
              action
              leading={<Patch icon="refresh" color={workspaceColor(t, "tasks")} />}
              onPress={() => setSorting(true)}
            />
          </RowGroup>
        </>
      )}
      {sorting && <OlderPlans items={older} day={day} onClose={() => setSorting(false)} />}
    </PictureScreen>
  );
}

/** A habit still open today. Log acts at once; an amount needs a number, so it opens the habit. */
function HabitDue({ habit }: { habit: TrackedHabit }) {
  const t = useTheme();
  const look = recordLook("habit", habit, useLooks());
  const entries = useHabitLog();
  const hold = useHabitMenu(habit, entries);
  const today = habitToday(habit);
  const open = () => router.push({ pathname: "/task-habit", params: { id: habit.id } });
  return (
    <PageRow
      title={habit.name}
      detail={`Habit · ${habitProgress(habit)} this week`}
      leading={
        <Patch
          round
          icon={lookIcon(look, habit.name, "refresh")}
          color={listTint(look.color, t.dark, workspaceColor(t, "tasks"))}
        />
      }
      onPress={open}
      hold={hold}
      trailing={
        <RowButton
          label="Log"
          accessibilityLabel={`Log ${habit.name} today`}
          disabled={entries.pending}
          onPress={() => {
            if (habit.kind === "yes_no" && today) void entries.log(habit, today, true);
            else open();
          }}
        />
      }
    />
  );
}
