import type { User } from "@personal-os/domain";
import type { QueryClient } from "@tanstack/react-query";

/**
 * Names the signed-in account in the Expo cache. Web components that Expo routes still use (the
 * Finance setup check) wait for `["me"]`, which only the web app's own cache used to hold, so the
 * Finances overview never left its loading placeholders. Kept for the cache's whole life: nothing
 * observes it here, and losing it would end those components' session.
 */
export function nameAccount(client: QueryClient, user: User) {
  client.setQueryDefaults(["me"], { gcTime: Number.POSITIVE_INFINITY });
  client.setQueryData(["me"], user);
  return client;
}
