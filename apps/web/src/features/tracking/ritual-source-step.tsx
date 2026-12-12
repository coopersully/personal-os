import {
  type RitualSourceData,
  type RitualStep,
  type RitualStepSource,
  ritualSourceReads,
  ritualSourceView,
  ritualStepType,
} from "@personal-os/domain";
import { useQuery } from "@tanstack/react-query";
import { Link } from "react-router-dom";
import { ChevronRightIcon } from "../../components/icons.js";
import { Button } from "../../components/ui/button.js";
import { Spinner } from "../../components/ui/spinner.js";
import { WeeklyPlan } from "./weekly-plan.js";

/** Reads the published answer a Show or Decide step displays. */
export type RitualSourceLoader = (
  reads: "today" | "finance",
) => Promise<RitualSourceData[keyof RitualSourceData]>;

/**
 * A Show step (a live, read-only view of one source) or a Decide step (what waits on you there,
 * finished with Done). Without a loader, as in the Mac's floating ritual window, it points to the
 * workspace instead of reading it.
 */
export function RitualSourceStep({
  step,
  timeZone,
  occurrenceId,
  load,
  done,
  disabled,
  onDone,
}: {
  timeZone: string;
  occurrenceId: string;
  step: RitualStep & { source: RitualStepSource };
  load?: RitualSourceLoader | undefined;
  done: boolean;
  disabled: boolean;
  onDone: () => void;
}) {
  const reads = ritualSourceReads(step.source);
  const query = useQuery({
    queryKey: ["ritual-source", reads],
    queryFn: async () => ({ [reads]: await load?.(reads) }) as RitualSourceData,
    enabled: !!load && step.source !== "tasks.weekly_plan",
    staleTime: 60_000,
  });
  const view = query.data ? ritualSourceView(step.source, query.data) : null;
  const decide = ritualStepType(step) === "decide";
  return (
    <section aria-label={step.label} className="flex flex-col gap-2">
      <p className="font-medium">
        {step.label}
        {decide && !step.optional ? (
          <span aria-hidden="true" className="text-destructive">
            *
          </span>
        ) : null}
      </p>
      {!load ? (
        <p className="text-sm text-muted-foreground">Open nohmi to see this step.</p>
      ) : step.source === "tasks.weekly_plan" ? (
        done ? null : (
          <WeeklyPlan disabled={disabled} timeZone={timeZone} occurrenceId={occurrenceId} />
        )
      ) : query.isError ? (
        <p className="text-sm text-muted-foreground">Couldn’t load this right now.</p>
      ) : !view ? (
        <Spinner aria-label="Loading" className="size-4" />
      ) : view.items.length === 0 ? (
        <p className="text-sm text-muted-foreground">{view.empty}</p>
      ) : (
        <ul className="flex flex-col gap-1">
          {view.items.map((item) => (
            <li key={item.id}>
              {item.path ? (
                <Link
                  to={item.path}
                  className="flex items-center justify-between gap-2 rounded-md px-2 py-1.5 hover:bg-secondary"
                >
                  <span className="flex min-w-0 flex-col">
                    <span className="truncate">{item.title}</span>
                    {item.detail ? (
                      <span className="text-xs text-muted-foreground">{item.detail}</span>
                    ) : null}
                  </span>
                  <ChevronRightIcon aria-hidden="true" className="size-4 shrink-0" />
                </Link>
              ) : (
                <span className="px-2 py-1.5">{item.title}</span>
              )}
            </li>
          ))}
        </ul>
      )}
      {decide ? (
        <Button
          variant={done ? "secondary" : "default"}
          size="sm"
          className="self-start"
          disabled={disabled || done}
          onClick={onDone}
        >
          {done ? "Decided" : "Done deciding"}
        </Button>
      ) : null}
    </section>
  );
}
