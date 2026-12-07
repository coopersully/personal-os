/**
 * The Expo-native browser shell (NOH-140 steps 1–2), off by default. With it on, a document
 * whose entry location the shell owns renders the session gates, rail, app bar and dock in
 * React Native Web instead of the web shell from `apps/web/src/app.tsx`. Step 4 (the fallback
 * loader) turns it on once web fallbacks load lazily.
 */
export const expoNativeShell = process.env.EXPO_PUBLIC_NOHMI_EXPO_SHELL === "1";
