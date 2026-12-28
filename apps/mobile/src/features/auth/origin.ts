import { resolveApiOrigin } from "./session";

const productionApiOrigin = "https://api.nohmi.xyz";
const legacyApiOrigin = "https://nohmi-api.coopersully.me";

export const mobileApiOrigin = resolveApiOrigin(
  process.env.EXPO_PUBLIC_API_URL ?? productionApiOrigin,
);
export const mobileAppOrigin = resolveApiOrigin(
  process.env.EXPO_PUBLIC_APP_URL ?? "https://app.nohmi.xyz",
);

/**
 * The part of a device storage name that keeps each server's data apart. Production keeps the name
 * from before it moved to nohmi.xyz, so the update does not sign anyone out or turn alerts off.
 */
export function originStorageScope(origin: string) {
  const name = origin === productionApiOrigin ? legacyApiOrigin : origin;
  return encodeURIComponent(name).replace(/%/g, "_");
}

/** A web link sent while the app was at an earlier address, as the same link on app.nohmi.xyz. */
export function currentWebLink(link: string) {
  return link.replace(
    /^https:\/\/nohmi\.(?:xyz|coopersully\.me)(?=[/?#]|$)/i,
    "https://app.nohmi.xyz",
  );
}
