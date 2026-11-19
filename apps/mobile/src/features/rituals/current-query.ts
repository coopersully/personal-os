import { useQuery } from "@tanstack/react-query";
import { useAuth } from "../auth/context";

export function useCurrentRitual() {
  const { state, session } = useAuth();
  const key = ["personal-rituals", state.user?.id, "current"];
  const query = useQuery({
    queryKey: key,
    queryFn: () => session.api().getCurrentRitual(),
    enabled: !!state.user,
    refetchInterval: 30_000,
  });
  return { key, query };
}
