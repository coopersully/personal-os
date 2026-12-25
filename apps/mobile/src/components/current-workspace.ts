import { useWorkspaceAccess } from "../navigation/access";
import { workspaceOrder } from "../navigation/workspace-motion";
import { workspaces } from "../theme";

const orderedWorkspaces = workspaceOrder.flatMap((id) =>
  workspaces.filter((workspace) => workspace.id === id),
);
export type Workspace = (typeof workspaces)[number];

/** The workspace a location shows; the first one covers every location outside a workspace. */
export function workspaceAt(path: string, available: readonly Workspace[]): Workspace {
  return (
    available.find(
      (workspace) =>
        path === `/${workspace.id}` ||
        path.startsWith(`/${workspace.id}/`) ||
        (workspace.id === "finances" && path.startsWith("/finance-")),
    ) ??
    available[0] ??
    workspaces[0]
  );
}

/** The workspaces this account can open, in the switcher's order. */
export function useMenuWorkspaces() {
  const access = useWorkspaceAccess();
  return orderedWorkspaces.filter(({ id }) => access.includes(id));
}
