import {
  isLocalToday,
  shortClock,
  TODAY_GLANCE_CHECKLIST_LIMIT,
  TODAY_GLANCE_NEEDS_YOU_LIMIT,
  type TodayGlance,
  type TodayGlanceChecklistItem,
  type TodayGlanceItem,
  type TodayGlanceTomorrowItem,
} from "@personal-os/domain";
import { router } from "expo-router";
import { type PropsWithChildren, type RefObject, useEffect, useRef, useState } from "react";
import { Platform, ScrollView, View } from "react-native";
import { Arrived } from "../../components/motion";
import { useTheme } from "../../theme";
import { LetterCard, letterWidth, sinceWords } from "../mail/letter-card";
import { CheckCircle, PageRow, RowGroup } from "../tasks/page-parts";
import { openGlancePath, type useTodayData, workspaceName } from "./live-data";
import { TodayRow, TodaySection, workspaceIcon } from "./today-list";

type Data = ReturnType<typeof useTodayData>;

/** The whole queue, not only the choices that reached the first five needs. */
export function todayDecisions(glance: TodayGlance): TodayGlanceItem[] {
  if (!glance.agentConnected) return [];
  return (glance.decisions ?? glance.needsYou).filter(
    (item) =>
      item.action === "yes_no" &&
      item.kind === "decision" &&
      (item.workspace === "calendar" || item.workspace === "tasks") &&
      item.path === "/reviews",
  );
}

/** A row that joins the page after it was read again settles in; the ones already there don't move. */
function Joining({ settled, children }: PropsWithChildren<{ settled: RefObject<boolean> }>) {
  const [Box] = useState(() => (settled.current ? Arrived : View));
  return <Box>{children}</Box>;
}
function useSettled() {
  const settled = useRef(false);
  useEffect(() => {
    settled.current = true;
  }, []);
  return settled;
}

/** One short row of Tasks: its circle, its name and when it is due. */
function TaskLine({
  title,
  value,
  spoken = value,
  late = false,
  done = false,
  hint,
  disabled,
  onCheck,
  onOpen,
}: {
  title: string;
  value?: string | undefined;
  /** The value in full, for VoiceOver. */
  spoken?: string | undefined;
  late?: boolean;
  done?: boolean;
  hint?: string | null | undefined;
  disabled: boolean;
  onCheck: () => unknown;
  onOpen: () => void;
}) {
  // The circle fills at the tap. The row leaves once Tasks has saved it, or the circle opens again.
  const [saving, setSaving] = useState(false);
  const shown = useRef(true);
  useEffect(() => {
    shown.current = true;
    return () => {
      shown.current = false;
    };
  }, []);
  const checked = done !== saving;
  return (
    <PageRow
      compact
      title={title}
      done={checked}
      value={value}
      late={late && !checked}
      accessibilityLabel={[title, spoken].filter(Boolean).join(", ")}
      accessibilityValue=""
      accessibilityHint={hint ?? undefined}
      onPress={onOpen}
      check={
        <CheckCircle
          compact
          label={`${done ? "Reopen" : "Complete"} ${title}`}
          checked={checked}
          disabled={disabled}
          onPress={() => {
            setSaving(true);
            void Promise.resolve(onCheck()).finally(() => {
              if (shown.current) setSaving(false);
            });
          }}
        />
      }
    />
  );
}

/** "10:30" for a time still ahead today, "Was due Sunday" once it has passed. */
function dueValue({ urgency, at, context }: TodayGlanceItem, timeZone: string) {
  return urgency === "timed_today" && at ? shortClock(at, timeZone) : (context ?? undefined);
}

/**
 * What needs the person: letters to answer in a row to swipe, then tasks as short rows, then
 * anything else. The server's order holds inside each.
 */
export function NeedsYou({
  glance,
  data,
  bleed,
  asked = [],
}: {
  glance: TodayGlance;
  data: Data;
  /** The page's side space, which the row of letters runs through. */
  bleed: number;
  /** Rows, by the start of their id, that the decision stack already asks about. */
  asked?: readonly string[];
}) {
  const t = useTheme();
  const settled = useSettled();
  const listed = glance.needsYou.filter((item) => item.kind !== "decision");
  const inStack = listed.filter((item) => asked.some((id) => item.id.startsWith(id)));
  const rows = listed
    .filter((item) => !inStack.includes(item))
    .slice(0, TODAY_GLANCE_NEEDS_YOU_LIMIT);
  const more = glance.more ?? [];
  if (!rows.length && !more.length) return null;
  const { timeZone, agentConnected } = glance;
  const now = new Date();
  const letters = rows.filter((item) => item.kind === "mail_thread");
  const tasks = rows.filter((item) => item.action === "complete");
  const others = rows.filter((item) => !letters.includes(item) && !tasks.includes(item));
  // Older servers send only a total, which cannot say where the rest are.
  const uncounted = glance.more
    ? 0
    : glance.verdict.count - rows.length - inStack.length - todayDecisions(glance).length;
  const letter = (item: TodayGlanceItem) => (
    <LetterCard
      from={{ name: item.person ?? null, address: item.personAddress ?? item.person ?? "" }}
      about={[
        item.at && sinceWords(item.at, now, timeZone),
        item.actBy && isLocalToday(item.actBy, now, timeZone) && "due today",
      ]
        .filter(Boolean)
        .join(" · ")}
      subject={item.title}
      hint={agentConnected ? (item.reason ?? undefined) : undefined}
      wide={letters.length === 1}
      onPress={() => openGlancePath(item.path)}
    />
  );
  return (
    <TodaySection title="Needs you" plain>
      {letters.length === 1 && letters[0] && letter(letters[0])}
      {letters.length > 1 && (
        <ScrollView
          horizontal
          showsHorizontalScrollIndicator={false}
          decelerationRate="fast"
          snapToInterval={letterWidth + letterGap}
          // Room for the paper's shadow, which a scroll view would cut off.
          style={{ marginHorizontal: -bleed, marginBottom: -12 }}
          contentContainerStyle={{ gap: letterGap, paddingHorizontal: bleed, paddingBottom: 12 }}
        >
          {letters.map((item) => (
            <Joining key={item.id} settled={settled}>
              {letter(item)}
            </Joining>
          ))}
        </ScrollView>
      )}
      {tasks.length + more.length + Math.max(0, uncounted) > 0 && (
        <RowGroup>
          {tasks.map((item) => (
            <Joining key={item.id} settled={settled}>
              <TaskLine
                title={item.title}
                value={dueValue(item, timeZone)}
                spoken={item.context ?? undefined}
                late={item.urgency === "overdue"}
                hint={agentConnected ? item.reason : null}
                disabled={data.pending}
                onCheck={() => data.complete(item)}
                onOpen={() => openGlancePath(item.path)}
              />
            </Joining>
          ))}
          {more.map(({ workspace, count }) => (
            <PageRow
              key={workspace}
              compact
              title={`${count} more in ${workspaceName[workspace]}`}
              onPress={() =>
                // The tasks counted here are today's, which the browser lists on their own.
                router.navigate(
                  workspace === "tasks" && Platform.OS === "web"
                    ? "/tasks?view=today"
                    : `/${workspace}`,
                )
              }
            />
          ))}
          {uncounted > 0 && (
            <PageRow key="more" compact title={`${uncounted} more in your workspaces`} />
          )}
        </RowGroup>
      )}
      {others.length > 0 && (
        <RowGroup>
          {others.map((item) => (
            <TodayRow
              key={item.id}
              icon={workspaceIcon[item.workspace]}
              color={t[item.workspace]}
              title={item.title}
              context={item.context}
              reason={agentConnected ? item.reason : null}
              onPress={() => openGlancePath(item.path)}
            />
          ))}
        </RowGroup>
      )}
    </TodaySection>
  );
}
const letterGap = 10;

/** The day's own list from Tasks, checked off in place. */
export function DailyChecklist({ items, data }: { items: TodayGlanceChecklistItem[]; data: Data }) {
  const settled = useSettled();
  if (!items.length) return null;
  return (
    <TodaySection title="Daily checklist" plain>
      <RowGroup>
        {items.slice(0, TODAY_GLANCE_CHECKLIST_LIMIT).map((item) => (
          <Joining key={item.id} settled={settled}>
            <TaskLine
              title={item.title}
              done={item.done}
              disabled={data.pending}
              onCheck={() => data.toggleChecklist(item)}
              onOpen={() => openGlancePath(item.path)}
            />
          </Joining>
        ))}
      </RowGroup>
    </TodaySection>
  );
}

const tomorrowTask = { planned: "Planned for", due: "Due" } as const;

/** Tomorrow's tasks, which can be finished tonight. */
export function TomorrowTasks({
  items,
  timeZone,
  data,
}: {
  items: readonly TodayGlanceTomorrowItem[];
  timeZone: string;
  data: Data;
}) {
  return (
    <RowGroup>
      {items.map((item) => {
        const when = shortClock(item.at, timeZone);
        return (
          <TaskLine
            key={item.recordId}
            title={item.title}
            value={when}
            spoken={item.kind === "event" ? when : `${tomorrowTask[item.kind]} ${when}`}
            disabled={data.pending}
            onCheck={() =>
              data.complete({
                kind: item.path.startsWith("/tasks?reminder=") ? "reminder" : "task",
                recordId: item.recordId,
              })
            }
            onOpen={() => openGlancePath(item.path)}
          />
        );
      })}
    </RowGroup>
  );
}
