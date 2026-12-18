/**
 * One route parameter as a single value. Expo Router keeps a repeated query key as an array; a
 * repeated or empty value names nothing, so it reads as absent.
 */
export function routeParam(value: string | readonly string[] | undefined): string | undefined {
  return typeof value === "string" && value ? value : undefined;
}
