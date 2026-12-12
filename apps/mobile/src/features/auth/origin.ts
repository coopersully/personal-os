import { resolveApiOrigin } from "./session";

export const mobileApiOrigin = resolveApiOrigin(
  process.env.EXPO_PUBLIC_API_URL ?? "https://nohmi-api.coopersully.me",
);
export const mobileAppOrigin = resolveApiOrigin(
  process.env.EXPO_PUBLIC_APP_URL ?? "https://nohmi.coopersully.me",
);
