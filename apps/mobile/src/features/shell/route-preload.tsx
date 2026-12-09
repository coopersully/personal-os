import { Navigator } from "expo-router";
import { useRouteNode } from "expo-router/build/Route";
import { useEffect } from "react";

type PreloadNode = { route: string; children: PreloadNode[]; loadRoute?: () => unknown };
type PreloadState = { index?: number; routes: { name: string; state?: PreloadState }[] };

/**
 * Starts loading the route modules that the navigator's focused path will render: from `node`
 * (a layout) down through each focused child. Loading a route twice is free; a failure here is
 * left for the route's own error boundary when it renders.
 */
export function preloadFocusedRoutes(node: PreloadNode | null, state: PreloadState | undefined) {
  let layout = node;
  let level = state;
  while (layout && level) {
    const focused = level.routes[level.index ?? level.routes.length - 1];
    const child = focused && layout.children.find((candidate) => candidate.route === focused.name);
    if (!child) return;
    try {
      const loading = child.loadRoute?.();
      if (loading && typeof (loading as PromiseLike<unknown>).then === "function")
        (loading as Promise<unknown>).then(undefined, () => {});
    } catch {
      return;
    }
    layout = child;
    level = focused.state;
  }
}

/**
 * Loads the entry's route modules while the session check runs (NOH-140). Without it the route
 * module starts loading only once the account opens, and its Suspense fallback then holds the
 * screen back for React's fallback throttle (300 ms) even after the module arrives.
 */
export function RoutePreload() {
  const { state } = Navigator.useContext();
  const node = useRouteNode() as PreloadNode | null;
  // biome-ignore lint/correctness/useExhaustiveDependencies: the document's entry only.
  useEffect(() => preloadFocusedRoutes(node, state as PreloadState), []);
  return null;
}
