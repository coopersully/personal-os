import { createContext, type ReactNode, useContext } from "react";
export const CardHeaderActionsContext = createContext<ReactNode>(null);
export function CardHeaderActions() {
  return <>{useContext(CardHeaderActionsContext)}</>;
}
