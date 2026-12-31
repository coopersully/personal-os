import { type Href, router, usePathname } from "expo-router";
import { createContext, type PropsWithChildren, useContext, useMemo, useRef } from "react";
import { Platform } from "react-native";
import { leavePage } from "../features/shell/leave-page";
import { ownerOf } from "./workspace-order";
import { workspaceHome } from "./workspace-pages";

type Open = (id: string) => boolean;
const MotionContext = createContext<{
  switchWorkspace: (id: string) => void;
  /** The iPhone's workspaces say how to open one that is already there. False when it isn't. */
  opener: { current: Open };
} | null>(null);

/**
 * Switches workspaces for the header and the pages above it. The header and the dock hold still:
 * only the page changes, with a short fade on iPhone (`WorkspaceStage`) and at once elsewhere.
 */
export function WorkspaceMotion({ children }: PropsWithChildren) {
  const path = useRef("");
  path.current = usePathname();
  const opener = useRef<Open>(() => false);
  const value = useMemo(
    () => ({
      opener,
      switchWorkspace: (id: string) => {
        if (id === (ownerOf(path.current) ?? "") || opener.current(id)) return;
        const href = workspaceHome(id) as Href;
        // A browser's Back returns to the workspace you left; on iPhone switching never stacks up.
        if (Platform.OS === "web") leavePage(() => router.push(href));
        else router.replace(href);
      },
    }),
    [],
  );
  return <MotionContext.Provider value={value}>{children}</MotionContext.Provider>;
}
export function useWorkspaceMotion() {
  return useContext(MotionContext);
}
