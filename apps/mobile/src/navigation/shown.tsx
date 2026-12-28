import { createContext, type PropsWithChildren, useContext } from "react";

const Shown = createContext(true);

/**
 * Whether the person is on this page. Workspaces stay in place while another one is open, and load
 * before they are first opened, so a page can exist without being shown. A page or sheet opened
 * above it doesn't count as leaving. Outside a workspace this is always true.
 */
export const useShown = () => useContext(Shown);

/** How often a page rereads: only while it is shown. */
export const useShownInterval = (interval: number | false) => (useShown() ? interval : false);

/** Says whether what is inside is shown. Nothing inside a hidden page is. */
export function ShownPage({ shown, children }: PropsWithChildren<{ shown: boolean }>) {
  const parent = useShown();
  return <Shown.Provider value={parent && shown}>{children}</Shown.Provider>;
}
