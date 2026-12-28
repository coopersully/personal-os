import { useWindowDimensions } from "react-native";

/** Words in an opened ritual stop growing here, so a step's own title stays the largest. */
export const largestWords = 1.6;
/** Past this size, things side by side go under each other instead of breaking inside a word. */
export const useLargeWords = () => useWindowDimensions().fontScale > 1.3;
