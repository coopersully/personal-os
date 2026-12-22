import { createContext, useContext } from "react";

/** Whether the browser frame already shows this page's name, so the page leaves its own out. */
export const ShellTitle = createContext(false);
export const useShellTitle = () => useContext(ShellTitle);
