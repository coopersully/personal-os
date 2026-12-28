import { createContext, type ReactNode } from "react";

/** The link a browser Finance page shows at its top right. Native routes have none. */
export const FinanceBrowserAction = createContext<ReactNode>(null);
