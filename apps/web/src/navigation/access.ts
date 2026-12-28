import { type WorkspaceAccess, workspaceAccess } from "@personal-os/client-features/navigation";
import { createContext, useContext } from "react";

/** What the signed-in account may open. Anything rendered outside a session has no limits to show. */
const AccessContext = createContext<WorkspaceAccess>(workspaceAccess(undefined));
export const WorkspaceAccessProvider = AccessContext.Provider;
export const useWorkspaceAccess = () => useContext(AccessContext);
