// Light public boundary for the Expo-native shell (apps/mobile): the web CSS, the controlled
// router and the renderer hooks, without the web shell. See src/renderer.tsx.
import type { ComponentProps, JSX, ReactNode } from "react";

export type RendererLocation = {
  location: string;
  navigate: (href: string, options: { replace: boolean }) => void;
};

export declare function RendererContext(
  props: RendererLocation & { children: ReactNode },
): JSX.Element;

export declare function useRendererLocation(): { pathname: string; search: string };
export declare function useRendererNavigate(): (
  url: string,
  options?: { replace?: boolean },
) => void;

export declare function FinanceWorkspaceAccess(props: { children: ReactNode }): ReactNode;

export declare function RendererLink(
  props: Omit<ComponentProps<"a">, "href"> & { to: string },
): JSX.Element;

export declare function useRendererPageHeader(): boolean;
export declare function RendererHeaderControls(props: {
  label: string;
  children: ReactNode;
}): JSX.Element | null;
