/**
 * Decides whether a page load can be served by the small public landing bundle. A visitor
 * without a session at the site root never needs the signed-in application code.
 */
export function isLandingRequest(
  location: Pick<Location, "pathname" | "search">,
  desktop: boolean,
) {
  if (desktop || location.pathname !== "/") return false;
  const query = new URLSearchParams(location.search);
  return !query.get("verifyEmail") && !query.get("resetPassword");
}
