import {
  type ProgressMeasure,
  type ProgressSuggestion,
  type ProgressWorkspace,
  progressValue,
  type WorkspaceProgress,
} from "@personal-os/domain";
import { useQueryClient } from "@tanstack/react-query";
import { type Href, router, useLocalSearchParams } from "expo-router";
import { useRef } from "react";
import { picturePalette } from "../../components/picture-palette";
import { Spark } from "../../components/spark";
import { useTheme, workspaceColor } from "../../theme";
import { useAuth } from "../auth/context";
import {
  type DecisionResult,
  type DecisionSide,
  DecisionStack,
  type StackDecision,
} from "../decisions/decision-stack";
import { undoOutcome } from "../decisions/undo-outcome";
import { openMonths } from "../finances/months-data";
import { PageRow, Patch, RowGroup, SectionTitle } from "../tasks/page-parts";
import { openProgress, useWorkspaceProgress } from "./data";
import { ProgressFrame } from "./frame";
import { HabitProgressPage } from "./habits-page";
import { ProgressBars, progressArtHeight, progressBarsWords } from "./pictures";
import { MeasureRecordsPage } from "./records-page";
import { mainMeasure, perPeriod, shownValue } from "./shapes";
import { SortOldTasksPage } from "./sort-page";

const palettes = {
  tasks: picturePalette.tasks,
  mail: picturePalette.mail,
  calendar: picturePalette.calendar,
  finances: picturePalette.okay,
  notes: picturePalette.notes,
};
const homes: Record<ProgressWorkspace, Href> = {
  tasks: "/tasks",
  mail: "/mail",
  calendar: "/calendar",
  finances: "/finances",
  notes: "/notes",
};

/** One number beside the person's own usual, and how it moved. */
function MeasureRow({ view, measure }: { view: WorkspaceProgress; measure: ProgressMeasure }) {
  const t = useTheme();
  const { label, unit, usual, values, key } = measure;
  const value = progressValue(shownValue(measure), unit);
  const compared =
    usual === null
      ? "Too early to compare"
      : `Usually ${progressValue(usual, unit)}${perPeriod(measure, view.period)}`;
  return (
    <PageRow
      title={label}
      detail={compared}
      accessibilityLabel={`${label}. ${compared}`}
      accessibilityHint={view.workspace === "finances" ? "Opens Months" : "Shows what was counted"}
      onPress={() =>
        view.workspace === "finances"
          ? openMonths()
          : openProgress(view.workspace, { measure: key })
      }
      chart={
        <Spark
          values={values.slice(-8)}
          color={workspaceColor(t, view.workspace)}
          strong={(index) => index >= Math.min(values.length, 8) - 3}
        />
      }
      value={value}
      action
    />
  );
}

type Suggested = StackDecision & { suggestion: ProgressSuggestion };
/** The page's one suggestion. "Not now" puts it away for four weeks. */
function Suggestion({ view }: { view: WorkspaceProgress }) {
  const { session, state } = useAuth();
  const client = useQueryClient();
  const owner = state.user?.id;
  const scope = useRef(owner);
  scope.current = owner;
  const { suggestion, workspace } = view;
  const reread = () => client.invalidateQueries({ queryKey: ["progress", owner] });
  const decisions: Suggested[] = suggestion
    ? [
        {
          key: `${suggestion.kind}:${suggestion.question}`,
          workspace,
          question: suggestion.question,
          reason: suggestion.reason,
          yesLabel: suggestion.yes,
          noLabel: "Not now",
          suggestion,
        },
      ]
    : [];
  async function decide(
    { suggestion: { kind, path } }: Suggested,
    side: DecisionSide,
  ): Promise<DecisionResult> {
    if (side === "yes") {
      router.push(path as Href);
      // Nothing is settled by opening a page, so the question stays until its work is done.
      return { outcome: "abandoned" };
    }
    const started = owner;
    await session.api().restProgress({ kind, resting: true });
    if (scope.current !== started) return { outcome: "abandoned" };
    await reread();
    return {
      outcome: "applied",
      title: "Put away for four weeks",
      undo: async () => {
        if (scope.current !== started) return "refused";
        try {
          await session.api().restProgress({ kind, resting: false });
          return "undone";
        } catch (error) {
          return undoOutcome(error);
        } finally {
          await reread();
        }
      },
    };
  }
  // The stack stays when there is nothing to ask, so Undo still works after the last answer.
  return <DecisionStack decisions={decisions} decide={decide} count={null} />;
}

/** What else a workspace keeps track of. */
function AlsoHere({ view }: { view: WorkspaceProgress }) {
  const t = useTheme();
  const { workspace, habits, goals } = view;
  const color = workspaceColor(t, workspace);
  const rows = [
    !!habits?.length && (
      <PageRow
        key="habits"
        title="Habits and rituals"
        detail={`${view.periods.length} weeks`}
        leading={<Patch icon="refresh" color={color} />}
        onPress={() => openProgress("tasks", { view: "habits" })}
      />
    ),
    !!goals?.active && (
      <PageRow
        key="goals"
        title="Goals"
        detail={[
          `${goals.active} active`,
          ...(goals.withoutMeasure ? [`${goals.withoutMeasure} without a measure`] : []),
          ...(goals.pastDate ? [`${goals.pastDate} past their date`] : []),
        ].join(", ")}
        leading={<Patch icon="flag" color={color} />}
        onPress={() => router.navigate("/tasks/goals")}
      />
    ),
    workspace === "finances" && (
      <PageRow
        key="months"
        title="Months"
        detail="Money in, spending and net worth"
        leading={<Patch icon="calendar" color={color} />}
        onPress={() => openMonths()}
      />
    ),
  ].filter(Boolean);
  if (!rows.length) return null;
  return (
    <>
      <SectionTitle title="Also here" />
      <RowGroup>{rows}</RowGroup>
    </>
  );
}

function WorkspacePage({ workspace }: { workspace: ProgressWorkspace }) {
  const query = useWorkspaceProgress(workspace);
  const view = query.data;
  const failed = query.isError && !view;
  // A new workspace has nothing to draw yet, so the page opens on its words alone.
  const drawn = !view || !!mainMeasure(view)?.values.some((value) => value !== null);
  return (
    <ProgressFrame
      title="Progress"
      parent={homes[workspace]}
      failed={failed ? () => void query.refetch() : undefined}
      picture={{
        palette: failed || view?.state === "unknown" ? picturePalette.fog : palettes[workspace],
        waiting: !view && !failed,
        title:
          view?.title ??
          (failed ? "I couldn’t load your progress" : "Looking back over your weeks"),
        detail:
          view && workspace === "tasks" && view.state !== "unknown"
            ? `Solid is finished, dashed is added. ${view.detail}`
            : view?.detail,
        artHeight: drawn ? progressArtHeight : 32,
        artLabel: view && drawn ? progressBarsWords(view) : undefined,
        art: (height, width) =>
          view &&
          drawn && <ProgressBars view={view} height={height} {...(width ? { width } : {})} />,
      }}
    >
      {view && (
        <>
          <Suggestion view={view} />
          <RowGroup>
            {view.measures.map((measure) => (
              <MeasureRow key={measure.key} view={view} measure={measure} />
            ))}
          </RowGroup>
          <AlsoHere view={view} />
        </>
      )}
    </ProgressFrame>
  );
}

/** A workspace's Progress page, or the page under it its address names. */
export function WorkspaceProgressPage({ workspace }: { workspace: ProgressWorkspace }) {
  const { view, measure } = useLocalSearchParams<{ view?: string; measure?: string }>();
  if (workspace === "tasks" && view === "sort") return <SortOldTasksPage />;
  if (workspace === "tasks" && view === "habits") return <HabitProgressPage />;
  if (measure && workspace !== "finances")
    return <MeasureRecordsPage workspace={workspace} measure={measure} />;
  return <WorkspacePage workspace={workspace} />;
}
