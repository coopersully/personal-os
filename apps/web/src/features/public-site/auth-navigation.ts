import { isAuthenticationPath } from "@personal-os/client-features/navigation";
import { returnDestination } from "../../navigation/destinations.js";

export { isAuthenticationPath };

/**
 * Where sign-in returns to. Delegates to the shared destination contract (NOH-156), so a legacy
 * `next` returns to its canonical destination, an invalid one to its family recovery, and an
 * external target or auth loop to Today on both hosts.
 */
export const authenticationDestination = returnDestination;
