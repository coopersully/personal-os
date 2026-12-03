import { createContext, type ReactNode } from "react";

export const InboxControls = createContext<{
  accountIds: string[] | undefined;
  title: string;
  heading: ReactNode;
} | null>(null);
