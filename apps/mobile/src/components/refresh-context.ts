import type { QueryClient } from "@tanstack/react-query";
import { createContext } from "react";

/** The signed-in query client, for components that also render without one. */
export const RefreshClient = createContext<QueryClient | null>(null);
