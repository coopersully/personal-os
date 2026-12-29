import { ApiClientError } from "@personal-os/api-client";
import {
  addLocalDays,
  type CreateTaskInput,
  createTaskInputSchema,
  dateIn,
  localDateAt,
  localDateToIso,
} from "@personal-os/domain";
import { randomUUID } from "expo-crypto";
import { router, useLocalSearchParams } from "expo-router";
import { type ComponentRef, useRef, useState } from "react";
import {
  Keyboard,
  type LayoutChangeEvent,
  ScrollView,
  useWindowDimensions,
  View,
} from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { useFormKeyboardOffset } from "../../components/forms/form-save";
import { useAuth } from "../auth/context";
import { BigInput, ChipStrip, CreateButton, CreateHeader } from "./create-page";
import { useTaskAction, useTaskApi, useTaskResources } from "./data";
import { DateField } from "./date-field";
import { chipWrap, PageChip } from "./page-parts";
import { formatEstimate } from "./presentation";
import { readQuickTask } from "./quick-task";
import { SkippedTimeProblem } from "./skipped-time-problem";
import { endsItsDay } from "./today-items";

/**
 * New task on iPhone: a small sheet over the page. Type, tap a day, done. "dentist friday 2pm"
 * fills the day and the time; tapping a filled chip gives its words back to the title.
 */
export function NewTaskSheet() {
  const params = useLocalSearchParams<{ listId?: string; projectId?: string }>();
  const { user } = useAuth().state;
  const timeZone = user?.planningTimezone ?? "UTC";
  const api = useTaskApi();
  const action = useTaskAction();
  const { lists, settings } = useTaskResources();
  const [idempotencyKey] = useState(randomUUID);
  const [typed, setTyped] = useState("");
  const [ignored, setIgnored] = useState<ReadonlySet<string>>(new Set());
  // Undefined follows the title; null is a choice of nothing.
  const [day, setDay] = useState<string | null>();
  const [dueAt, setDueAt] = useState<string | null>();
  const [listId, setListId] = useState(params.listId);
  const [open, setOpen] = useState<"day" | "time" | "list" | null>(null);
  // A save that may have reached the server is only ever sent again as it was.
  const [unsure, setUnsure] = useState<CreateTaskInput | null>(null);

  const scroll = useRef<ComponentRef<typeof ScrollView>>(null);
  const { height } = useWindowDimensions();
  const keyboard = useFormKeyboardOffset();
  const insets = useSafeAreaInsets();

  const now = new Date();
  const today = localDateAt(now, timeZone);
  const near = { today: localDateToIso(today), tomorrow: localDateToIso(addLocalDays(today, 1)) };
  const active = (lists.data ?? []).filter(
    (row) => row.availability === "active" && !row.deletedAt,
  );
  const read = readQuickTask(typed, {
    now,
    timeZone,
    // A task in a project stays in that project's list.
    lists: params.projectId ? [] : active,
    ignored,
    day,
  });
  // From To-do a task is for today until something says otherwise.
  const usual = params.projectId || params.listId || read.dueAt ? null : near.today;
  const workDay = day === undefined ? (read.workDay ?? usual) : day;
  const reminder = dueAt === undefined ? (read.dueAt ?? null) : dueAt;
  const skippedTime = dueAt === undefined && !!read.skippedTime;
  const preferred = settings.data?.preferences.defaultCaptureListId;
  const list =
    active.find((row) => row.id === (listId ?? read.listId)) ??
    active.find((row) => row.id === preferred) ??
    active.find((row) => row.kind === "inbox");
  // The server knows a project's list, and refuses a task sent to any other.
  const targetList = params.projectId ? params.listId : list?.id;
  const ignore = (key: string | undefined) => {
    if (key) setIgnored((keys) => new Set([...keys, key]));
  };
  const toggle = (value: string) => {
    if (workDay !== value) return setDay(value);
    ignore(read.keys.day);
    setDay(null);
  };
  const words = (value: string, options: Intl.DateTimeFormatOptions) =>
    new Intl.DateTimeFormat("en-US", options).format(new Date(value));
  const dayWords = (value: string) =>
    value === near.today
      ? "Today"
      : value === near.tomorrow
        ? "Tomorrow"
        : words(`${value}T12:00:00Z`, {
            weekday: "short",
            month: "short",
            day: "numeric",
            timeZone: "UTC",
          });
  const timeWords = (value: string) => {
    const date = dateIn(timeZone, new Date(value));
    const clock = words(value, { hour: "numeric", minute: "2-digit", timeZone });
    // A deadline without a time ends its day, and the day chip already names its own.
    if (endsItsDay(value, timeZone)) return `Due ${dayWords(date)}`;
    return date === workDay ? clock : `${dayWords(date)}, ${clock}`;
  };
  const other = !!workDay && workDay !== near.today && workDay !== near.tomorrow;

  const values = () =>
    createTaskInputSchema.parse({
      title: read.title,
      workDay,
      dueAt: reminder,
      timezone: reminder ? timeZone : null,
      estimateMinutes: read.estimateMinutes ?? null,
      listId: targetList,
      projectId: params.projectId,
      lifecycle: "open",
      idempotencyKey,
    });
  const save = () => {
    if (skippedTime) return;
    let input: CreateTaskInput;
    void action.run(
      "Adding…",
      () => {
        input = unsure ?? values();
        return api.createTask(input);
      },
      () => router.back(),
      (error) => {
        if (!(error instanceof ApiClientError) || error.status >= 500) setUnsure(input ?? null);
      },
      () => ({
        message: ["Added", workDay && dayWords(workDay), reminder && timeWords(reminder)]
          .filter(Boolean)
          .join(" · "),
      }),
      (task) => api.trashTask(task.id, { expectedRevision: task.revision }),
    );
  };
  const more = () =>
    router.replace({
      pathname: "/task-editor",
      params: {
        kind: "task",
        ...(params.projectId ? { projectId: params.projectId } : {}),
        ...(targetList ? { listId: targetList } : {}),
        ...(typed.trim() ? { title: read.title } : {}),
        ...(workDay ? { workDay } : {}),
        ...(reminder ? { dueAt: reminder } : {}),
        ...(read.estimateMinutes ? { estimate: String(read.estimateMinutes) } : {}),
      },
    });
  const show = (part: typeof open) => {
    // A calendar needs the room the keyboard takes.
    Keyboard.dismiss();
    setOpen((current) => (current === part ? null : part));
  };
  /** Around whatever is open: it scrolls to the top of the form, above the pinned button. */
  const reveal = ({ nativeEvent }: LayoutChangeEvent) =>
    scroll.current?.scrollTo({ y: nativeEvent.layout.y, animated: true });
  return (
    <View
      testID="new-task-sheet"
      style={{
        maxHeight: sheetRoom(height, insets, keyboard),
        paddingTop: 20,
        paddingBottom: keyboard ? 12 : 34,
      }}
    >
      <View style={{ paddingHorizontal: 18 }}>
        <CreateHeader title="New task" onClose={() => router.back()} />
      </View>
      {/* The sheet moves a scroll view it finds directly inside it over the title, so this holds it. */}
      <View collapsable={false} style={{ flexShrink: 1 }}>
        <ScrollView
          ref={scroll}
          bounces={false}
          keyboardShouldPersistTaps="handled"
          style={{ flexGrow: 0, flexShrink: 1 }}
          contentContainerStyle={{ paddingHorizontal: 18 }}
        >
          <View
            style={{ gap: 14, paddingVertical: 14 }}
            pointerEvents={unsure || action.pending ? "none" : "auto"}
          >
            <View style={{ flexDirection: "row" }}>
              <BigInput
                label="Task"
                placeholder="Book dentist"
                value={typed}
                onChangeText={setTyped}
                maxLength={240}
                returnKeyType="done"
              />
            </View>
            {skippedTime && <SkippedTimeProblem label="Task" />}
            <View style={chipWrap}>
              <PageChip
                label="Today"
                on={workDay === near.today}
                onPress={() => toggle(near.today)}
              />
              <PageChip
                label="Tomorrow"
                on={workDay === near.tomorrow}
                onPress={() => toggle(near.tomorrow)}
              />
              <PageChip
                label={other ? dayWords(workDay) : "Pick a date"}
                on={other}
                onPress={() => (other && day === undefined ? toggle(workDay) : show("day"))}
              />
              {!!read.estimateMinutes && (
                <PageChip
                  label={formatEstimate(read.estimateMinutes)}
                  on
                  onPress={() => ignore(read.keys.length)}
                />
              )}
            </View>
            <View style={chipWrap}>
              {!params.projectId && (
                <PageChip
                  label={list?.name ?? "Inbox"}
                  icon={!list || list.kind === "inbox" ? "inbox" : "views"}
                  onPress={() => show("list")}
                />
              )}
              <PageChip
                label={reminder ? timeWords(reminder) : "Reminder"}
                icon="clock"
                on={!!reminder}
                onPress={() => {
                  if (!reminder) return show("time");
                  ignore(read.keys.time);
                  ignore(read.keys.deadline);
                  setDueAt(null);
                  setOpen(null);
                }}
              />
              <PageChip label="More" icon="more" onPress={more} disabled={skippedTime} />
            </View>
            {open && (
              <View key={open} onLayout={reveal}>
                {open === "day" && (
                  <DateField
                    dateOnly
                    open
                    label="Day"
                    value={workDay}
                    onChange={setDay}
                    onClose={() => setOpen(null)}
                  />
                )}
                {open === "time" && (
                  <DateField
                    due
                    open
                    label="Remind me"
                    value={reminder}
                    onChange={setDueAt}
                    onClose={() => setOpen(null)}
                  />
                )}
                {open === "list" && (
                  <ChipStrip>
                    {active.map((row) => (
                      <PageChip
                        key={row.id}
                        label={row.name}
                        on={row.id === list?.id}
                        onPress={() => {
                          ignore(read.keys.list);
                          setListId(row.id);
                          setOpen(null);
                        }}
                      />
                    ))}
                  </ChipStrip>
                )}
              </View>
            )}
          </View>
        </ScrollView>
      </View>
      <View style={{ paddingHorizontal: 18 }}>
        <CreateButton
          label={unsure ? "Try again" : "Add task"}
          disabled={
            skippedTime || !typed.trim() || !(targetList || params.projectId) || action.pending
          }
          onPress={save}
        />
      </View>
    </View>
  );
}

/**
 * The most the sheet's content can take; past it the form scrolls and Add task stays in view. iOS
 * stops a sheet a little under the clock and adds the home indicator's space below the content, so
 * anything taller ends up behind the keyboard.
 */
export const sheetRoom = (
  height: number,
  insets: { top: number; bottom: number },
  keyboard: number,
) => height - insets.top - insets.bottom - 20 - keyboard;
