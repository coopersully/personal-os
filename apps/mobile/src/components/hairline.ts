import { Platform, StyleSheet } from "react-native";

/** One thin line that still shows: a pixel in a browser, two on an iPhone. */
export const hairline = Platform.OS === "web" ? 1 : StyleSheet.hairlineWidth * 2;
