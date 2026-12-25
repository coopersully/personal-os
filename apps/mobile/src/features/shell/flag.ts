/**
 * The Expo-native browser shell (NOH-140), on in every export: browser, Mac app and iPhone share
 * one interface. It renders the session gates, rail, app bar, dock and docked manager in React
 * Native Web, draws sign-in, registration and setup itself, and loads the web host on demand only
 * for locations Expo does not own. `EXPO_PUBLIC_PERSONAL_OS_EXPO_SHELL=0` at export time still
 * opens every document in the compatibility web host, for comparison only; a production build
 * refuses it.
 */
export const expoNativeShell = process.env.EXPO_PUBLIC_PERSONAL_OS_EXPO_SHELL !== "0";
