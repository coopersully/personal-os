import type { ProgressMeasure, ProgressWorkspace, WorkspaceProgress } from "@personal-os/domain";
import { useQueries, useQuery } from "@tanstack/react-query";
import { type Href, router } from "expo-router";
import type { RowAction } from "../../components/row-action-button";
import { useAuth } from "../auth/context";
import { leavePage } from "../shell/leave-page";
import { recordPeriods } from "./shapes";

/** Every read on these pages, for pull to refresh and after an answer. */
export const progressReads = ["progress"] as const;

export function useProgressOverview(wanted = true) {
  const { session, state } = useAuth();
  const owner = state.user?.id;
  return useQuery({
    queryKey: ["progress", owner],
    queryFn: () => session.api().getProgress(),
    enabled: !!owner && wanted,
  });
}
export function useWorkspaceProgress(workspace: ProgressWorkspace) {
  const { session, state } = useAuth();
  const owner = state.user?.id;
  return useQuery({
    queryKey: ["progress", owner, workspace],
    queryFn: () => session.api().getWorkspaceProgress(workspace),
    enabled: !!owner,
  });
}
/** The records behind one number, for each period it is made of. */
export function useProgressRecords(
  view: WorkspaceProgress | undefined,
  measure: ProgressMeasure | undefined,
) {
  const { session, state } = useAuth();
  const owner = state.user?.id;
  const periods = view && measure ? recordPeriods(view, measure) : [];
  const reads = useQueries({
    queries: periods.map(({ period }) => ({
      queryKey: ["progress", owner, view?.workspace, measure?.key, period],
      queryFn: () =>
        session
          .api()
          .listProgressRecords(
            view?.workspace as ProgressWorkspace,
            measure?.key as ProgressMeasure["key"],
            period,
          ),
    })),
  });
  return periods.map(({ period }, index) => ({
    period,
    read: reads[index] as (typeof reads)[number],
  }));
}

export type ProgressView = "sort" | "habits";
/** Opens a workspace's Progress page, or one of the pages under it. */
export const openProgress = (
  workspace: ProgressWorkspace,
  params: { view?: ProgressView; measure?: ProgressMeasure["key"] } = {},
) =>
  // In a browser the page it opens over goes, with anything still being written there.
  leavePage(() => router.push({ pathname: `/${workspace}/progress`, params } as Href));

/** The row that opens the page with every workspace. */
export const progressOverviewAction: RowAction = {
  id: "progress",
  label: "How it’s going",
  icon: "history",
  menuOnly: true,
  onPress: () => leavePage(() => router.push("/progress" as Href)),
};

/** The row in a workspace's "…" that opens its Progress page. */
export const progressAction = (workspace: ProgressWorkspace): RowAction => ({
  id: "progress",
  label: "Progress",
  icon: "history",
  menuOnly: true,
  onPress: () => openProgress(workspace),
});
