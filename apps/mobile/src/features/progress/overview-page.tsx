import {
  type ProgressOverview,
  progressWorkspaceName,
  progressWorkspaces,
  type WorkspaceProgress,
} from "@personal-os/domain";
import { Text } from "react-native";
import type { IconName } from "../../components/icons";
import { picturePalette } from "../../components/picture-palette";
import { Spark } from "../../components/spark";
import { useTheme, workspaceColor } from "../../theme";
import { PageRow, Patch, RowGroup } from "../tasks/page-parts";
import { openProgress, useProgressOverview } from "./data";
import { ProgressFrame } from "./frame";
import { StandingPicture, standingArtHeight } from "./pictures";
import { mainMeasure } from "./shapes";

const icons = {
  tasks: "tasks",
  mail: "mail",
  calendar: "calendar",
  finances: "finances",
  notes: "note",
} satisfies Record<WorkspaceProgress["workspace"], IconName>;

const stateWords: Record<WorkspaceProgress["state"], string> = {
  behind: "could use a hand",
  steady: "is steady",
  better: "is better than usual",
  unknown: "is too early to tell",
};
/** "Tasks could use a hand". */
export const standingWords = ({ workspace, state }: WorkspaceProgress) =>
  `${progressWorkspaceName[workspace]} ${stateWords[state]}`;

/** Names what couldn't be read, so its absence is never taken for good news. */
export const missingWords = (missing: ProgressOverview["missing"]) =>
  missing
    .map(({ workspace }) => `${progressWorkspaceName[workspace]} couldn’t be read right now.`)
    .join(" ");

/** Every workspace at once, each against its own usual. It opens from Today and the week's plan. */
export function ProgressOverviewPage() {
  const t = useTheme();
  const query = useProgressOverview();
  const overview = query.data;
  const failed = query.isError && !overview;
  const fixed = progressWorkspaces.flatMap(
    (name) => overview?.workspaces.filter(({ workspace }) => workspace === name) ?? [],
  );
  return (
    <ProgressFrame
      title="How it’s going"
      parent="/"
      failed={failed ? () => void query.refetch() : undefined}
      picture={{
        palette: picturePalette.night,
        waiting: !overview && !failed,
        title:
          overview?.title ??
          (failed ? "I couldn’t load your progress" : "Looking back over your weeks"),
        detail: overview && "Above the dotted line is better than your usual.",
        artHeight: standingArtHeight,
        artLabel: fixed.map(standingWords).join(". "),
        art: (height, width) =>
          overview && (
            <StandingPicture workspaces={fixed} height={height} {...(width ? { width } : {})} />
          ),
      }}
    >
      {overview && (
        <>
          <RowGroup>
            {overview.workspaces.map((view) => {
              const color = workspaceColor(t, view.workspace);
              const values = mainMeasure(view)?.values.slice(-8) ?? [];
              return (
                <PageRow
                  key={view.workspace}
                  title={standingWords(view)}
                  detail={view.detail}
                  leading={<Patch icon={icons[view.workspace]} color={color} />}
                  chart={
                    <Spark
                      values={values}
                      color={color}
                      strong={(index) => index >= values.length - 3}
                    />
                  }
                  onPress={() => openProgress(view.workspace)}
                />
              );
            })}
          </RowGroup>
          {overview.missing.length > 0 && (
            <Text maxFontSizeMultiplier={1.6} style={{ color: t.secondary, fontSize: 14 }}>
              {missingWords(overview.missing)}
            </Text>
          )}
        </>
      )}
    </ProgressFrame>
  );
}
