import { createContext, useContext } from "react";

/** The header below the status bar, with the room above and under it. */
export const workspaceHeaderHeight = 62;
/** Space reserved inside page content for the fixed workspace header. */
export const WorkspaceHeaderInset = createContext(0);
export const useWorkspaceHeaderInset = () => useContext(WorkspaceHeaderInset);

/** Whether Today's sky is behind the header, and whether the page has scrolled under it. */
export const WorkspaceHeroVisibility = createContext<{
  current: (visible: boolean, scrolled?: boolean) => void;
}>({
  current: () => {},
});

/**
 * A page with a large drawing says how dark the sky behind the header is, and null once the
 * drawing scrolls away or the page loses focus. Only the page that set a tone can clear it.
 * Once the page scrolls, `backdrop` is the sky's color, which the header lays over its blur of what
 * passes under it.
 */
export type HeroTone = "dark" | "light" | null;
export const WorkspaceHeroTone = createContext<{
  current: (owner: string, tone: HeroTone, backdrop?: string) => void;
}>({ current: () => {} });
