import { ApiClientError } from "@personal-os/api-client";
import { isReadFailureOwned } from "../../components/read-feedback-scope";
import { workspaceApp } from "../../navigation/workspace-app";
import { nameList } from "../search/failure";

export type DecisionSource = {
  workspace: "calendar" | "tasks" | "finances";
  isError: boolean;
  error: unknown;
  errorUpdatedAt: number;
};

/** "Tasks and Calendar decisions", or plain "decisions" in an app that asks only its own. */
const decisionsOf = (sources: readonly DecisionSource[]) =>
  sources.every(({ workspace }) => workspace === workspaceApp)
    ? "decisions"
    : `${nameList(sources.map(({ workspace }) => workspace))} decisions`;

/** The account may not read this workspace's decisions; asking again cannot change that. */
export const deniedSource = (error: unknown) =>
  error instanceof ApiClientError && error.status === 403;

/**
 * The one Sonner error for the decision sources of a queue. In the cross-workspace queue one
 * workspace's failure never hides another's decisions: failed sources are named with a retry,
 * and a source the account may not read is named apart and never retried.
 */
export function decisionSourceFailure(sources: readonly DecisionSource[]) {
  const failed = sources.filter((source) => source.isError);
  const retryable = failed.filter((source) => !deniedSource(source.error));
  const denied = failed.filter((source) => deniedSource(source.error));
  const newest = Math.max(...failed.map((source) => source.errorUpdatedAt));
  const parts: string[] = [];
  if (retryable.length) parts.push(`Couldn’t load ${decisionsOf(retryable)}.`);
  if (denied.length) parts.push(`This account doesn’t have access to ${decisionsOf(denied)}.`);
  return {
    /** A pull to refresh announced the newest failure; any older one was reported when it happened. */
    announced: failed.some(
      (source) => source.errorUpdatedAt === newest && isReadFailureOwned(source.error),
    ),
    message: parts.join(" "),
    /** Changes when a source fails again, so a repeated failure is reported again. */
    signature: failed.map((source) => `${source.workspace}:${source.errorUpdatedAt}`).join(" "),
    retryable: retryable.map((source) => source.workspace),
  };
}

/** A source counts as settled for the empty state once it answered or was denied. */
export const sourceSettled = (source: { isSuccess: boolean; error: unknown }) =>
  source.isSuccess || deniedSource(source.error);
