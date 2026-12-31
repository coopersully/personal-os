import { Stack } from "expo-router";
import { type ReactElement, useState } from "react";
import { useHeldPath } from "../navigation/held-path";
import { ShownPage } from "../navigation/shown";
import { ownerOf } from "../navigation/workspace-order";
import {
  selectedPage,
  type WorkspacePageDefinition,
  type WorkspaceWithPages,
  wayBetween,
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
  const way = wayBetween(workspace, from, to);
  if (!way || motionIsStill()) return "none";
  // On iPhone these two are each other's mirror. "slide_from_right" is the system's own push.
  return way > 0 ? "simple_push" : "slide_from_left";
}

/** A slide takes a little longer on screen than it is asked to. */
const onScreen = motion.slide + 50;

type Trip = {
  /** The place in the bar the person is at, and the one its page slides in over. */
  place: string | null;
  from: string | null;
  /** The page sliding in now, and when it is done. iOS starts the next slide only then. */
  sliding: string | null;
  until: number;
};
function goTo(place: string | null, { place: last, sliding, until }: Trip, now: number): Trip {
  // A page tapped during a slide comes in over the one that is arriving, not one that was skipped.
  if (now < until) return { place, from: sliding, sliding, until };
  // The page that had to wait is sliding in itself.
  if (sliding !== last && now < until + onScreen)
    return { place, from: last, sliding: last, until: until + onScreen };
  return { place, from: last, sliding: place, until: last === null ? 0 : now + onScreen };
}

/**
 * The pages of one workspace. A page in the bar slides in from its side of the bar, and is still
 * where it was left when the person comes back to it. A page opened from inside another fades in,
 * and a swipe goes back.
 */
export function WorkspaceTabs({ workspace }: { workspace: WorkspaceWithPages }) {
  const path = useHeldPath();
  const page = ownerOf(path) === workspace ? path.split("/")[2] || "index" : null;
  const place = page === null ? null : selectedPage(path);
  const [trip, setTrip] = useState<Trip>({ place, from: null, sliding: place, until: 0 });
  if (trip.place !== place) setTrip(goTo(place, trip, Date.now()));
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
