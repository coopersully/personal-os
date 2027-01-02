import {
  addDays,
  formatDateOnly,
  PROGRESS_OLD_TASK_DAYS,
  type ProgressMeasure,
  type ProgressRecord,
  type ProgressWorkspace,
  progressValue,
} from "@personal-os/domain";
import { type Href, router } from "expo-router";
import { Text } from "react-native";
import { Action } from "../../components/forms/form-rows";
import { Placeholder } from "../../components/placeholder";
import { useTheme } from "../../theme";
import { useAuth } from "../auth/context";
import { PageRow, RowGroup, SectionTitle } from "../tasks/page-parts";
import { useProgressRecords, useWorkspaceProgress } from "./data";
import { ProgressSubpage } from "./frame";
import { perPeriod, shownValue } from "./shapes";

/** "Dec 21 to 27", "Dec 28 to Jan 3". */
export function weekSpan(start: string) {
  const end = addDays(start, 6);
  const day = (date: string, month: boolean) =>
    formatDateOnly(date, { day: "numeric", ...(month ? { month: "short" } : {}) });
  return `${day(start, true)} to ${day(end, start.slice(0, 7) !== end.slice(0, 7))}`;
}

const howCounted: Partial<Record<ProgressMeasure["key"], string>> = {
  finished: "Tasks that repeat aren’t counted.",
  added: "Tasks that repeat aren’t counted.",
  old_open: `Waiting over ${PROGRESS_OLD_TASK_DAYS} days at the end of last week. Tasks that repeat aren’t counted.`,
  reply_hours:
    "From the first message waiting for you until your reply. Automated mail isn’t counted.",
  filed: "Mail an agent put away for you. What your rules keep out of the Inbox isn’t counted.",
  moved_back: "Mail you took back after an agent or a rule put it away.",
  people_hours: "Plans with someone else in them. Two at once count once.",
  evenings_free: "Evenings with under an hour of plans between 6 and 10 PM.",
  clashes: "Plans that overlap. Your own repeating reminders aren’t counted.",
  written: "New pages. Templates aren’t counted.",
  returned: "Pages from an earlier week that you changed.",
};

/** In the time zone the weeks are counted in, whatever the device's own is. */
const when = (record: ProgressRecord, timeZone: string | undefined) =>
  new Intl.DateTimeFormat(undefined, {
    timeZone,
    weekday: "short",
    month: "short",
    day: "numeric",
  }).format(new Date(record.at));

/** Exactly what one number counted, week by week. */
export function MeasureRecordsPage({
  workspace,
  measure: key,
}: {
  workspace: ProgressWorkspace;
  measure: string;
}) {
  const t = useTheme();
  const query = useWorkspaceProgress(workspace);
  const measure = query.data?.measures.find((item) => item.key === key);
  const weeks = useProgressRecords(query.data, measure);
  const counted = measure && howCounted[measure.key];
  const title = measure?.label ?? "Progress";
  const shown = measure ? shownValue(measure) : null;
  const value = measure && progressValue(shown, measure.unit);
  return (
    <ProgressSubpage
      title={title}
      parent={`/${workspace}/progress` as Href}
      heading={
        measure && shown !== null
          ? measure.key === "old_open"
            ? `${value} ${value === "1" ? "has" : "have"} waited over ${PROGRESS_OLD_TASK_DAYS} days`
            : `${title}: ${value}${perPeriod(measure, "week")} lately`
          : title
      }
      {...(counted ? { detail: counted } : {})}
    >
      {query.isPending && <Placeholder label="Loading the records" />}
      {query.isError && !query.data && (
        <Action label="Try again" onPress={() => void query.refetch()} />
      )}
      {weeks.map(({ period, read }) => (
        <Week
          key={period}
          title={measure?.key === "old_open" ? "Oldest last" : weekSpan(period)}
          read={read}
        >
          {read.data && !read.data.records.length && (
            <Text maxFontSizeMultiplier={1.6} style={{ color: t.secondary, fontSize: 16 }}>
              None this week
            </Text>
          )}
        </Week>
      ))}
    </ProgressSubpage>
  );
}

function Week({
  title,
  read,
  children,
}: {
  title: string;
  read: ReturnType<typeof useProgressRecords>[number]["read"];
  children: React.ReactNode;
}) {
  const t = useTheme();
  const { data } = read;
  const timeZone = useAuth().state.user?.planningTimezone ?? undefined;
  const left = data ? data.total - data.records.length : 0;
  return (
    <>
      <SectionTitle title={title} />
      {read.isPending && <Placeholder label={`Loading ${title}`} />}
      {read.isError && !data && <Action label="Try again" onPress={() => void read.refetch()} />}
      {children}
      {!!data?.records.length && (
        <RowGroup>
          {data.records.map((record) => (
            <PageRow
              key={record.id}
              title={record.title}
              detail={when(record, timeZone)}
              onPress={record.path ? () => router.push(record.path as Href) : undefined}
            />
          ))}
        </RowGroup>
      )}
      {left > 0 && (
        <Text maxFontSizeMultiplier={1.6} style={{ color: t.secondary, fontSize: 14 }}>
          {`And ${left.toLocaleString("en-US")} more`}
        </Text>
      )}
    </>
  );
}
