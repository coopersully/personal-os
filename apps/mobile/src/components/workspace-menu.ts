import { type Href, router } from "expo-router";
import { leavePage } from "../features/shell/leave-page";
import { useWorkspaceAccess } from "../navigation/access";
import { workspaceTile } from "../navigation/workspace-palette";
import { useTheme } from "../theme";
import { useMenuWorkspaces } from "./current-workspace";
import type { DropdownGroup } from "./dropdown";
import { headerPlaces } from "./header-places";
import { useWorkspaceStatuses } from "./workspace-status";

const elsewhere = [
  { id: "memory", ...headerPlaces.memory },
  { id: "agents", ...headerPlaces.agents },
  { id: "settings", label: "Settings", icon: "settings", path: "/settings" },
] as const;

/**
 * Every place in nohmi, for the menu under a workspace's name: the workspaces with how each is doing,
 * then Memory, Agents and Settings. `current` is a workspace or one of those three.
 */
export function useWorkspaceMenu({
  current,
  open,
  onWorkspace,
}: {
  current: string | null;
  /** The statuses are read while the menu shows. */
  open: boolean;
  onWorkspace: (id: string) => void;
}): DropdownGroup[] {
  const t = useTheme();
  const access = useWorkspaceAccess();
  const workspaces = useMenuWorkspaces();
  const statuses = useWorkspaceStatuses(open);
  return [
    {
      id: "workspaces",
      items: workspaces.map(({ id, label, icon }) => ({
        id,
        label,
        icon,
        detail: statuses[id],
        tile: workspaceTile[id],
        here: id === current ? workspaceTile[id][1] : undefined,
        onPress: () => id !== current && onWorkspace(id),
      })),
    },
    {
      id: "elsewhere",
      buttons: true,
      items: elsewhere
        .filter(({ path }) => access.opens(path))
        .map(({ id, label, icon, path }) => ({
          id,
          label,
          icon,
          here: id === current ? t.ink : undefined,
          onPress: () => {
            if (id !== current) leavePage(() => router.navigate(path as Href));
          },
        })),
    },
  ];
}
