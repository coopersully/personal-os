/**
 * The Expo-native browser shell (NOH-140), on by default. It renders the session gates, rail,
 * app bar, dock and docked manager in React Native Web, and loads the web host on demand only
 * for locations Expo does not own. Kill switch: build with `EXPO_PUBLIC_PERSONAL_OS_EXPO_SHELL=0` to
 * return every document to the compatibility web host (the web shell around Expo routes).
 */
export const expoNativeShell = process.env.EXPO_PUBLIC_PERSONAL_OS_EXPO_SHELL !== "0";
