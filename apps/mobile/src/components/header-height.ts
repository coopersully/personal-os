import { createContext } from "react";

/** Only iPhone screens have a system bar over them. */
export const HeaderHeight = createContext<number | undefined>(undefined);
