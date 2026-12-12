import { type FamilyParse, href, invalid, readKeys, unmodeled, valid } from "./url.js";

/**
 * Today, manager conversation and decision queues. Canonical: `/today`, `/messages[?workspace=]`,
 * `/reviews` and `/{calendar,mail,tasks,finances}/decisions`. Legacy: `/agent-chat` (the same
 * conversation) and `/{workspace}/messages`, which the web app redirects to
 * `/messages?workspace=<workspace>`. Query keys on Today and the queues are unmodeled.
 */
export const decisionWorkspaces = ["calendar", "mail", "tasks", "finances"] as const;
export type DecisionWorkspace = (typeof decisionWorkspaces)[number];

export type TodayDestination =
  | { family: "today"; screen: "today" }
  | { family: "today"; screen: "messages"; workspace?: DecisionWorkspace }
  | { family: "today"; screen: "decisions"; workspace?: DecisionWorkspace };

const workspaceOf = (value: string | undefined) =>
  decisionWorkspaces.find((candidate) => candidate === value);

function bare(
  params: URLSearchParams,
  destination: TodayDestination,
): FamilyParse<TodayDestination> {
  return params.size ? unmodeled() : valid(destination);
}

function messages(
  params: URLSearchParams,
  legacyWorkspace?: DecisionWorkspace,
): FamilyParse<TodayDestination> {
  const read = readKeys(params, ["workspace"]);
  if (read === "unmodeled") return unmodeled();
  if (read === "ambiguous") return invalid("ambiguous-parameter");
  const requested = read.one.workspace;
  // The web redirect overwrites any `workspace` key with the one in the path.
  const workspace = legacyWorkspace ?? workspaceOf(requested);
  if (!legacyWorkspace && requested !== undefined && !workspace) return invalid("malformed-value");
  return valid(
    workspace
      ? { family: "today", screen: "messages", workspace }
      : { family: "today", screen: "messages" },
  );
}

export function parseTodayDestination(
  path: string,
  params: URLSearchParams,
): FamilyParse<TodayDestination> | undefined {
  if (path === "/today") return bare(params, { family: "today", screen: "today" });
  if (path === "/messages" || path === "/agent-chat") return messages(params);
  if (path === "/reviews") return bare(params, { family: "today", screen: "decisions" });
  const [, first, second, ...rest] = path.split("/");
  const workspace = workspaceOf(first);
  if (!workspace || rest.length) return undefined;
  if (second === "decisions")
    return bare(params, { family: "today", screen: "decisions", workspace });
  if (second === "messages") return messages(params, workspace);
  return undefined;
}

export function todayDestinationHref(destination: TodayDestination): string {
  switch (destination.screen) {
    case "today":
      return "/today";
    case "messages":
      return href("/messages", [["workspace", destination.workspace]]);
    case "decisions":
      return destination.workspace ? `/${destination.workspace}/decisions` : "/reviews";
  }
}
