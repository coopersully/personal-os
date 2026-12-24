import { createContext, useContext } from "react";

/** The search header below the status bar, with the room under it. */
export const workspaceHeaderHeight = 76;
/** Space reserved inside page content for the transparent, fixed workspace search header. */
export const WorkspaceHeaderInset = createContext(0);
export const useWorkspaceHeaderInset = () => useContext(WorkspaceHeaderInset);

export const WorkspaceHeroVisibility = createContext<{ current: (visible: boolean) => void }>({
  current: () => {},
});

/**
 * A page with a large drawing says how dark the sky behind the header is, and null once the
 * drawing scrolls away or the page loses focus. Only the page that set a tone can clear it.
 * Once the page scrolls, `backdrop` is the sky's color, drawn behind the header so that nothing
 * passing under it can be read through the clock or the search field.
 */
export type HeroTone = "dark" | "light" | null;
export const WorkspaceHeroTone = createContext<{
  current: (owner: string, tone: HeroTone, backdrop?: string) => void;
}>({ current: () => {} });
