// Public boundary for the Expo project (apps/mobile). It type-checks against this declaration
// instead of compiling the web sources with mobile compiler options. The renderer hooks load
// without the web pages, from `@personal-os/web/renderer`.
import type { User } from "@personal-os/domain";
import type { JSX, ReactNode } from "react";
import type { RendererLocation } from "./renderer";

/** The web host's own query cache, kept by a host across mounts (opaque to the Expo project). */
export type WebQueryClient = { clear(): void };

export declare function createWebQueryClient(): WebQueryClient;

/** The web pages at `router`'s location, or a Mac app overlay window without one. */
export declare function ExpoWebHost(props: {
  /** The signed-in account; the public downloads page needs none. */
  user?: User;
  router?: RendererLocation;
  queryClient?: WebQueryClient;
}): JSX.Element;

/** The Mac app's server settings for the signed-out and recovery screens (NOH-300). */
export declare function DesktopServerSettings(): JSX.Element;

/** Holds `children` behind the Mac app's startup update gate (NOH-300). */
export declare function DesktopStartupHold(props: { children: ReactNode }): ReactNode;
