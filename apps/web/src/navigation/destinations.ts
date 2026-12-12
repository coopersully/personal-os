import {
  type Destination,
  destinationHref,
  type NavigationResolution,
  navigationReturnTarget,
  resolveNavigation,
  signInHref,
} from "@personal-os/client-features/navigation";
import { useCallback } from "react";
import { type NavigateOptions, type Path, useNavigate } from "react-router-dom";

/**
 * React Router adapter for the shared navigation destinations (NOH-145). The compatibility
 * renderer and the Vite release use it; the Expo Router adapter lives in
 * `apps/mobile/src/navigation`. Both normalize through `resolveNavigation`, so a legacy link,
 * an invalid id or a return target resolves the same way on either host.
 */

type RouterLocation = Pick<Path, "pathname" | "search" | "hash">;

/** The React Router location for a destination's canonical path. */
export function destinationLocation(destination: Destination): Pick<Path, "pathname" | "search"> {
  const url = new URL(destinationHref(destination), "https://nohmi.invalid");
  return { pathname: url.pathname, search: url.search };
}

/** Navigates to a typed destination. */
export function useNavigateToDestination() {
  const navigate = useNavigate();
  return useCallback(
    (destination: Destination, options?: NavigateOptions) =>
      navigate(destinationLocation(destination), options),
    [navigate],
  );
}

const written = ({ pathname, search, hash }: RouterLocation) => `${pathname}${search}${hash}`;

/**
 * What this host does with the current location. The Vite host has no route for Expo screen
 * addresses such as `/task-editor`, so those redirect to their canonical browser path here.
 */
export function webNavigation(location: RouterLocation): NavigationResolution {
  return resolveNavigation(written(location), { keepScreens: false });
}

/** Where sign-in returns to, from the sign-in screen's search string; `/today` by default. */
export function returnDestination(search: string): string {
  return navigationReturnTarget(new URLSearchParams(search).get("next")) ?? "/today";
}

/** The sign-in redirect for a signed-out visit to `location`. */
export function signInRedirect(location: RouterLocation): string {
  return signInHref(written(location));
}
