import { Stack } from "expo-router";
import type { ReactElement } from "react";
import { useHeldPath } from "../navigation/held-path";
import { ShownPage } from "../navigation/shown";
import { ownerOf } from "../navigation/workspace-order";
import {
  type WorkspacePageDefinition,
  type WorkspaceWithPages,
  workspacePages,
} from "../navigation/workspace-pages";
import { motion } from "../theme";
import { KeptRoom } from "./kept-room";

/** Pages with no place in the bar that are there once, like the ones in it. */
const once: Partial<Record<WorkspaceWithPages, readonly string[]>> = { mail: ["compose"] };

/**
 * The pages of one workspace. A page in the bar opens at once and is still where it was left when
 * the person comes back to it. A page opened from inside another fades in, and a swipe goes back.
 */
export function WorkspaceTabs({ workspace }: { workspace: WorkspaceWithPages }) {
  const path = useHeldPath();
  const page = ownerOf(path) === workspace ? path.split("/")[2] || "index" : null;
  const pages: readonly WorkspacePageDefinition[] = workspacePages[workspace];
  const kept = [
    // First, because a stack opens on its first page.
    "index",
    ...pages.flatMap(({ name, apart }) => (apart || name === "index" ? [] : [name])),
    ...(once[workspace] ?? []),
  ];
  return (
    <Stack
      screenOptions={{ headerShown: false, animation: "fade", animationDuration: motion.fade }}
      screenLayout={({ route, children }: { route: { name: string }; children: ReactElement }) => (
        // Without a page of its own on screen, the workspace says whether this is shown.
        <ShownPage shown={page === null || route.name === page}>
          <KeptRoom>{children}</KeptRoom>
        </ShownPage>
      )}
    >
      {kept.map((name) => (
        <Stack.Screen
          key={name}
          name={name}
          dangerouslySingular
          options={{ animation: "none", gestureEnabled: false }}
        />
      ))}
    </Stack>
  );
}
