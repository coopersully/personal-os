import { useFocusEffect } from "expo-router";
import { useCallback } from "react";
import { AppState } from "react-native";

/** Query refetches return result objects on failure. Retry while the waiting screen is visible. */
export function useSetupPoll(
  enabled: boolean,
  refetch: (options: { cancelRefetch: false }) => Promise<{ isError: boolean }>,
) {
  useFocusEffect(
    useCallback(() => {
      if (!enabled) return;
      let mounted = true;
      let busy = false;
      let delay = 5000;
      let timer: ReturnType<typeof setTimeout> | undefined;
      const poll = async () => {
        clearTimeout(timer);
        if (!mounted || busy || AppState.currentState !== "active") return;
        busy = true;
        try {
          const result = await refetch({ cancelRefetch: false });
          delay = result.isError ? Math.min(delay * 2, 30000) : 5000;
        } finally {
          busy = false;
          if (mounted && AppState.currentState === "active") timer = setTimeout(poll, delay);
        }
      };
      void poll();
      const sub = AppState.addEventListener("change", (state) => {
        if (state === "active") void poll();
        else clearTimeout(timer);
      });
      return () => {
        mounted = false;
        clearTimeout(timer);
        sub.remove();
      };
    }, [enabled, refetch]),
  );
}
