/**
 * The Expo-native browser shell (NOH-140), opt-in with `EXPO_PUBLIC_PERSONAL_OS_EXPO_SHELL=1` at
 * export time. It renders the session gates, rail, app bar, dock and docked manager in React
 * Native Web, and loads the web host on demand only for locations Expo does not own. It stays off
 * by default until its sign-in screens match the web ones (policy links, registration) and its
 * Mail header honours the reader layout (NOH-237); without it every document uses the
 * compatibility web host, which itself loads on demand.
 */
export const expoNativeShell = process.env.EXPO_PUBLIC_PERSONAL_OS_EXPO_SHELL === "1";
