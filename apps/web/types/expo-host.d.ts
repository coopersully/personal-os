// Public boundary for the Expo project (apps/mobile). It type-checks against this declaration
// instead of compiling the web sources with mobile compiler options. The renderer hooks are also
// available, without the web shell, from `@personal-os/web/renderer`.
import type { User } from "@personal-os/domain";
import type { JSX, ReactNode } from "react";
import type { RendererLocation } from "./renderer";

export type { RendererLocation } from "./renderer";
export {
  FinanceWorkspaceAccess,
  RendererContext,
  RendererLink,
  useRendererLocation,
  useRendererNavigate,
} from "./renderer";

/** The web host's own query cache, kept by a host across mounts (opaque to the Expo project). */
export type WebQueryClient = { clear(): void };

export declare function createWebQueryClient(): WebQueryClient;

export declare function ExpoWebHost(props: {
  workspace?: {
    owns(pathname: string, search: string): boolean;
    pathname: string;
    wrap(user: User, content: ReactNode): ReactNode;
    render(active: boolean): ReactNode;
    manager(): ReactNode;
    onSignedOut(): void;
    enter(href: string): void;
  } | null;
  router?: RendererLocation;
  queryClient?: WebQueryClient;
}): JSX.Element;

export declare function expoRendererTransport(): { origin: string; fetch: typeof globalThis.fetch };

/** The Mac app's server settings for the signed-out and recovery screens (NOH-300). */
export declare function DesktopServerSettings(): JSX.Element;

/** Holds `children` behind the Mac app's startup update gate (NOH-300). */
export declare function DesktopStartupHold(props: { children: ReactNode }): ReactNode;
