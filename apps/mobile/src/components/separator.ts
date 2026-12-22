import { Platform } from "react-native";

/**
 * The width of a line between adjoining rows or regions. Phone lists keep the platform's row
 * separators; the browser and Mac app separate by surface and spacing alone.
 */
export function separatorWidth(width: number) {
  return Platform.OS === "web" ? 0 : width;
}
