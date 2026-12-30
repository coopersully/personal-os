import { createContext } from "react";

/**
 * Whether a control sits straight in a group, whose rows each bring their own side padding. Groups
 * turn it on; anything inside one that pads its own content, or opens a page of its own, turns it off.
 */
export const InGroup = createContext(false);
