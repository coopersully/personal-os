/**
 * The Expo-native browser shell (NOH-140), opt-in with `EXPO_PUBLIC_PERSONAL_OS_EXPO_SHELL=1` at
 * export time. It renders the session gates, rail, app bar, dock and docked manager in React
 * Native Web, draws sign-in, registration and setup itself, and loads the web host on demand only
 * for locations Expo does not own. It stays off by default until the remaining NOH-237 items in
 * docs/engineering/expo-web-migration.md ("Before the shell becomes the default") are closed;
 * without it every document uses the compatibility web host, which itself loads on demand.
 */
export const expoNativeShell = process.env.EXPO_PUBLIC_PERSONAL_OS_EXPO_SHELL === "1";
