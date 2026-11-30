import { createContext, useContext, type ReactNode } from "react";
export const CardHeaderActionsContext = createContext<ReactNode>(null);
export function CardHeaderActions() {
  return <>{useContext(CardHeaderActionsContext)}</>;
}
