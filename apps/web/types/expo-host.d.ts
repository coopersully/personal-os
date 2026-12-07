// Public boundary for the Expo project (apps/mobile). It type-checks against this declaration
// instead of compiling the web sources with mobile compiler options.
import type { User } from "@personal-os/domain";
import type { ComponentProps, JSX, ReactNode } from "react";

export declare function ExpoWebHost(props: {
  workspace?: {
    owns(pathname: string, search: string): boolean;
    pathname: string;
    wrap(user: User, content: ReactNode): ReactNode;
    render(active: boolean): ReactNode;
    manager(): ReactNode;
    onSignedOut(): void;
    enter(href: string): void;
  };
}): JSX.Element;

export declare function expoRendererTransport(): { origin: string; fetch: typeof globalThis.fetch };

export declare function RendererContext(props: {
  location: string;
  navigate: (href: string, options: { replace: boolean }) => void;
  children: ReactNode;
}): JSX.Element;

export declare function useRendererLocation(): { pathname: string; search: string };
export declare function useRendererNavigate(): (
  url: string,
  options?: { replace?: boolean },
) => void;

export declare function FinanceWorkspaceAccess(props: { children: ReactNode }): ReactNode;

export declare function RendererLink(
  props: Omit<ComponentProps<"a">, "href"> & { to: string },
): JSX.Element;
