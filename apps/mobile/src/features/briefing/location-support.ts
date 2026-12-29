import { Platform } from "react-native";

type Policy = { allowsFeature: (name: string) => boolean };
/** A denied or unknown host policy cannot be overridden by browser permission. */
export function supportsLocalWeather() {
  if (Platform.OS !== "web") return true;
  if (typeof document === "undefined" || typeof navigator === "undefined" || !navigator.geolocation)
    return false;
  const host = document as Document & { permissionsPolicy?: Policy; featurePolicy?: Policy };
  return (host.permissionsPolicy ?? host.featurePolicy)?.allowsFeature("geolocation") === true;
}
