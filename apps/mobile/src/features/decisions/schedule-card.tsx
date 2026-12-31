import { dayAndClock, scheduleQuestion } from "@personal-os/domain";
import type { DecisionFace } from "./decision-card";
import { MovePicture, WhenPicture } from "./decision-pictures";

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
  const now = new Date();
  const current = from ? dayAndClock(from, now, timeZone) : null;
  return {
    question: scheduleQuestion({ workspace, title: name, at, now, timeZone }),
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
