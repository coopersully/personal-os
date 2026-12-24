import { createContext, useContext } from "react";

/** Space reserved inside page content for the transparent, fixed workspace search header. */
export const WorkspaceHeaderInset = createContext(0);
export const useWorkspaceHeaderInset = () => useContext(WorkspaceHeaderInset);

export const WorkspaceHeroVisibility = createContext<{ current: (visible: boolean) => void }>({
  current: () => {},
});

/**
 * A page with a large drawing says how dark the sky behind the header is, and null once the
 * drawing scrolls away or the page loses focus. Only the page that set a tone can clear it.
 */
export type HeroTone = "dark" | "light" | null;
export const WorkspaceHeroTone = createContext<{
  current: (owner: string, tone: HeroTone) => void;
}>({ current: () => {} });
