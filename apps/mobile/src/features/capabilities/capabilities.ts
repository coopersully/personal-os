import { hasServerCapability, type ServerCapabilityKey } from "@personal-os/domain";
import { useQuery } from "@tanstack/react-query";
import { useAuth } from "../auth/context";

/**
 * Whether the server this session talks to serves a feature: true, false, or undefined while
 * the answer is loading. Screens render by this, never by catching a 404 from the feature itself.
 */
export function useServerCapability(key: ServerCapabilityKey): boolean | undefined {
  const { session, state } = useAuth();
  const owner = state.user?.id;
  const query = useQuery({
    queryKey: ["capabilities", owner],
    queryFn: () => session.api().getServerCapabilities(),
    enabled: Boolean(owner),
    staleTime: 5 * 60_000,
  });
  // A failed read is treated as no gated features: the screen degrades, it never guesses.
  if (query.isError) return false;
  return query.data ? hasServerCapability(query.data, key) : undefined;
}
