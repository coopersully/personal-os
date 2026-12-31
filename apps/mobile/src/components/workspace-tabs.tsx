import { Stack } from "expo-router";
import { type ReactElement, useState } from "react";
import { useHeldPath } from "../navigation/held-path";
import { ShownPage } from "../navigation/shown";
import { ownerOf } from "../navigation/workspace-order";
import {
  selectedPage,
  type WorkspacePageDefinition,
  type WorkspaceWithPages,
  workspacePages,
} from "../navigation/workspace-pages";
import { motion } from "../theme";
import { KeptRoom } from "./kept-room";
import { motionIsStill } from "./motion";

/** Pages with no place in the bar that are there once, like the ones in it. */
const once: Partial<Record<WorkspaceWithPages, readonly string[]>> = { mail: ["compose"] };

/**
 * How a page in the bar opens from another one: from the side its place in the bar is on. Pages
 * without a place there, and one opened along with its workspace, open at once.
 */
function slide(workspace: WorkspaceWithPages, from: string | null, to: string) {
  const place = (page: string | null) =>
    workspacePages[workspace].findIndex(({ name }) => name === page);
  const way = place(to) - place(from);
  if (place(from) < 0 || place(to) < 0 || !way || motionIsStill()) return "none";
  // On iPhone these two are each other's mirror. "slide_from_right" is the system's own push.
  return way > 0 ? "simple_push" : "slide_from_left";
}

/**
 * The pages of one workspace. A page in the bar slides in from its side of the bar, and is still
 * where it was left when the person comes back to it. A page opened from inside another fades in,
 * and a swipe goes back.
 */
export function WorkspaceTabs({ workspace }: { workspace: WorkspaceWithPages }) {
  const path = useHeldPath();
  const page = ownerOf(path) === workspace ? path.split("/")[2] || "index" : null;
  // The place in the bar the person is at, and the one they came from.
  const place = page === null ? null : selectedPage(path);
  const [trip, setTrip] = useState<{ place: string | null; from: string | null }>({
    place,
    from: null,
  });
  if (trip.place !== place) setTrip({ place, from: trip.place });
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
          options={{
            // Every other page is already set to come from its side, because the path can change a
            // moment after the stack does. The open one keeps the way it came.
            animation: slide(workspace, name === trip.place ? trip.from : trip.place, name),
            animationDuration: motion.slide,
            // Only one of the two ways would darken the page that is left.
            fullScreenGestureShadowEnabled: false,
            gestureEnabled: false,
          }}
        />
      ))}
    </Stack>
  );
}
