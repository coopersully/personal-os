import { createContext } from "react";

export const ManagerPaneVisibility = createContext<{
  open: boolean;
  setOpen: (open: boolean) => void;
} | null>(null);
