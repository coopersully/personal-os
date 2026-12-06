import { createContext } from "react";

/**
 * True inside the compatibility web host, whose web shell draws the workspace's own floating
 * create button; Expo screens there leave capture to it so a page never shows two.
 */
export const WebShellOwnsCapture = createContext(false);
