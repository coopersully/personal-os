import { type Href, router, usePathname } from "expo-router";
import { useAuth } from "../features/auth/context";
import { workspaceSettingsPath } from "../features/settings/navigation";
import { leavePage } from "../features/shell/leave-page";
import { useWorkspaceAccess } from "../navigation/access";
import { useMenuWorkspaces, workspaceAt } from "./current-workspace";
import type { DropdownGroup } from "./dropdown";
import { useLogout } from "./use-logout";

/** The signed-in account, its settings and sign-out, for the menu under an account button. */
export function useAccountMenu(): DropdownGroup[] {
  const { state } = useAuth();
  const access = useWorkspaceAccess();
  const current = workspaceAt(usePathname(), useMenuWorkspaces());
  const { logout, signingOut } = useLogout();
  const places = [
    {
      id: "chat",
      label: "Agent chat",
      icon: "comment",
      path: access.full ? "/agent-chat" : "/finances/chat",
    },
    { id: "settings", label: "Settings", icon: "settings", path: "/settings" },
    {
      id: "workspace",
      label: `${current.label} settings`,
      icon: current.icon,
      path: workspaceSettingsPath(current.id),
    },
    { id: "agents", label: "Agent settings", icon: "agent", path: "/settings/agents" },
  ] as const;
  return [
    {
      id: "account",
      title: state.user?.email,
      items: places
        // Today has no settings of its own, so its row would repeat Settings.
        .filter(
          ({ id, path }) => access.opens(path) && (id !== "workspace" || path !== "/settings"),
        )
        .map(({ id, label, icon, path }) => ({
          id,
          label,
          icon,
          onPress: () => leavePage(() => router.navigate(path as Href)),
        })),
    },
    {
      id: "leave",
      items: [
        {
          id: "logout",
          label: "Sign out",
          icon: "logout",
          destructive: true,
          disabled: signingOut,
          onPress: () => void logout(),
        },
      ],
    },
  ];
}
