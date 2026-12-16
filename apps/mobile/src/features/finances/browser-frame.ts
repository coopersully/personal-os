import { createContext, type ReactNode } from "react";

/** Only the browser's workspace layout can supply these. Native routes own their titles. */
export const FinanceBrowserFrame = createContext<{
  shellTitle: boolean;
  inlineAction: ReactNode;
} | null>(null);
