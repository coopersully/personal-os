/** Initial UI state for the design build only; omitted from normal app behavior. */
export function prototypeParameter(name: string): string | null {
  return process.env.EXPO_PUBLIC_MOBILE_PROTOTYPE === "1" && typeof location !== "undefined"
    ? new URLSearchParams(location.search).get(name)
    : null;
}
