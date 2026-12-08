import { createContext, useContext } from "react";
import type { Animated } from "react-native";

/**
 * How far an open decision has joined the composer under it: 0 apart, 1 joined into one shape
 * with no rounding between them. Present only where a composer sits under the dock.
 */
export const DockJoin = createContext<Animated.Value | null>(null);

export const useDockJoin = () => useContext(DockJoin);
