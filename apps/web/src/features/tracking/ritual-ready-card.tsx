import {
  latestRitualResponses,
  type RitualOccurrence,
  ritualAnswerIsValid,
  type WeatherSnapshot,
} from "@personal-os/domain";
import { forwardRef, useId } from "react";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "../../components/ui/card.js";
import { Progress } from "../../components/ui/progress.js";
import { RitualWeatherSky } from "./ritual-weather-sky.js";

export function ritualClock(instant: number | string, timeZone: string) {
  return new Date(instant).toLocaleTimeString(undefined, {
    timeZone,
    hour: "numeric",
    minute: "2-digit",
  });
}

export function ritualStepProgress(occurrence: RitualOccurrence) {
  const answers = latestRitualResponses(occurrence);
  const steps = occurrence.definition.steps;
  const done = steps.filter((step) => {
    const answer = answers[step.id];
    return answer?.submitted && ritualAnswerIsValid(step, answer.value);
  }).length;
  return { done, total: steps.length };
}

/**
 * The macOS resting ritual: a quiet card that fills its own small native window and opens into the
 * checklist only when asked. The native window owns placement; the web never floats this card.
 */
export const RitualReadyCard = forwardRef<
  HTMLButtonElement,
  {
    occurrence: RitualOccurrence;
    weather: WeatherSnapshot | undefined;
    now: number;
    onOpen: () => void;
  }
>(function RitualReadyCard({ occurrence, weather, now, onOpen }, ref) {
  const details = useId();
  const kind = occurrence.definition.kind;
  const label = kind === "night" ? "evening" : "morning";
  const { done, total } = ritualStepProgress(occurrence);
  return (
    <div className="ritual-ready-card" data-ritual-kind={kind}>
      <RitualWeatherSky kind={kind} timeZone={occurrence.timeZone} observed={{ weather }} />
      <Card size="sm" className="ritual-ready-card__content">
        <CardHeader>
          <CardTitle>Your {label} ritual is ready</CardTitle>
          <CardDescription id={details}>{`${done} of ${total} steps done`}</CardDescription>
        </CardHeader>
        <CardContent className="flex flex-col gap-2">
          <Progress value={total ? (done / total) * 100 : 0} aria-hidden="true" />
          <p className="text-lg font-semibold tabular-nums">
            {ritualClock(now, occurrence.timeZone)}
          </p>
        </CardContent>
      </Card>
      <button
        ref={ref}
        type="button"
        className="ritual-ready-card__open"
        aria-label={`Open ${label} ritual`}
        aria-describedby={details}
        onClick={onOpen}
      />
    </div>
  );
});
