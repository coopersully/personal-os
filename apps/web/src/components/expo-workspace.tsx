import { createContext, type ReactNode } from "react";

/** What the Expo shell gives the web pages it still renders inside it. */
export type ExpoWorkspace = {
  /** The shell's own manager conversation and draft, shown in the web chat pane. */
  manager: () => ReactNode;
  onSignedOut: () => void;
};

export const ExpoWorkspaceContext = createContext<ExpoWorkspace | null>(null);
