import { isLocalToday, shortClock } from "@personal-os/domain";
import type { DecisionFace } from "./decision-card";
import { MovePicture, WhenPicture } from "./decision-pictures";

const daysNamed = 6 * 86_400_000;

/** "11:00", "Tuesday at 9:00" or "December 29 at 9:00", with no day named for today. */
function whenWords(at: string, timeZone: string) {
  const now = new Date();
  const clock = shortClock(at, timeZone);
  if (isLocalToday(at, now, timeZone)) return { day: null, clock };
  const near = Date.parse(at) - now.getTime() < daysNamed;
  const day = new Intl.DateTimeFormat("en-US", {
    ...(near ? { weekday: "long" } : { month: "long", day: "numeric" }),
    timeZone,
  }).format(new Date(at));
  return { day, clock };
}

/** A proposed time for a task or an event: one question, the same wherever its card shows. */
export function scheduleFace({
  workspace,
  title: name,
  at,
  endsAt,
  from,
  timeZone,
}: {
  workspace: "tasks" | "calendar";
  title: string;
  at: string;
  endsAt?: string | null | undefined;
  /** The time it has now, when that is known. */
  from?: string | null | undefined;
  timeZone: string;
}): Pick<DecisionFace, "question" | "detail" | "picture" | "yesLabel" | "noLabel"> {
  const { day, clock } = whenWords(at, timeZone);
  const when = day ? `${day} at ${clock}` : clock;
  const title = `“${name}”`;
  const current = from ? whenWords(from, timeZone) : null;
  return {
    question:
      workspace === "calendar"
        ? `Move ${title} to ${when}?`
        : `Do ${title} ${day ? "on" : "at"} ${when}?`,
    detail: current
      ? `Currently ${[current.day, current.clock].filter(Boolean).join(" at ")}`
      : name,
    picture: from ? (
      <MovePicture from={from} to={at} endsAt={endsAt} timeZone={timeZone} workspace={workspace} />
    ) : (
      <WhenPicture at={at} endsAt={endsAt} timeZone={timeZone} workspace={workspace} title={name} />
    ),
    yesLabel: workspace === "calendar" ? "Move it" : "Schedule it",
    noLabel: from || workspace === "calendar" ? "Keep its time" : "Don’t schedule",
  };
}
