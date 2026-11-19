import { useQuery } from "@tanstack/react-query";
import Constants from "expo-constants";
import * as SecureStore from "expo-secure-store";
import { useEffect, useRef } from "react";
import { AppState } from "react-native";
import { toast } from "sonner-native";
import { useAuth } from "../auth/context";
import { ritualActivityContent, scheduledRitualActivities } from "./activity-state";

// Serialized native operations prevent an older update from racing sign-out cleanup.
let queue: Promise<unknown> = Promise.resolve();
const activityOwnerKey = "personal-os.ritual-activity-owner";
export function RitualActivityProvider() {
  const { state } = useAuth();
  return Constants.executionEnvironment === "storeClient" ||
    state.status === "checking" ||
    state.status === "unavailable" ? null : (
    <NativeActivity owner={state.status === "signedIn" ? state.user.id : null} />
  );
}
function NativeActivity({ owner }: { owner: string | null }) {
  const { session } = useAuth();
  const attempted = useRef<string | null>(null);
  const displayedOccurrence = useRef<string | null>(null);
  const generation = useRef(0);
  const authorizedGeneration = useRef(0);
  const currentOwner = useRef(owner);
  currentOwner.current = owner;
  const query = useQuery({
    queryKey: ["personal-rituals", owner, "current"],
    queryFn: () => session.api().getCurrentRitual(),
    enabled: !!owner,
    refetchInterval: 30_000,
    refetchIntervalInBackground: false,
  });
  useEffect(() => {
    const listener = AppState.addEventListener("change", (next) => {
      if (next === "active" && owner) void query.refetch();
    });
    return () => listener.remove();
  }, [owner, query.refetch]);
  // Preserve same-owner schedules through offline launches; only auth changes revoke them.
  useEffect(() => {
    const epoch = ++generation.current;
    currentOwner.current = owner;
    attempted.current = null;
    displayedOccurrence.current = null;
    queue = queue
      .then(async () => {
        const storedOwner = await SecureStore.getItemAsync(activityOwnerKey);
        if (currentOwner.current !== owner || generation.current !== epoch) return;
        if (!owner || storedOwner !== owner) {
          const { default: activity } = await import("./live-activity");
          for (const instance of activity.getInstances()) await instance.end("immediate");
          await activity.syncScheduled([]);
          if (owner) await SecureStore.setItemAsync(activityOwnerKey, owner);
          else await SecureStore.deleteItemAsync(activityOwnerKey);
        }
        authorizedGeneration.current = epoch;
      })
      .catch(() =>
        toast.error("Couldn’t reconcile lock-screen rituals. Reopen nohmi to retry.", {
          id: "ritual-activity",
        }),
      );
    return () => {
      generation.current += 1;
      currentOwner.current = null;
    };
  }, [owner]);
  useEffect(() => {
    if (!owner || !query.data) return;
    const data = query.data;
    const epoch = generation.current;
    queue = queue
      .then(async () => {
        if (
          currentOwner.current !== owner ||
          generation.current !== epoch ||
          authorizedGeneration.current !== epoch
        )
          return;
        const { default: activity } = await import("./live-activity");
        if (
          currentOwner.current !== owner ||
          generation.current !== epoch ||
          authorizedGeneration.current !== epoch
        )
          return;
        const now = new Date().toISOString();
        if (AppState.currentState === "active") {
          try {
            await activity.syncScheduled(
              scheduledRitualActivities(
                [...(data.current ? [data.current] : []), ...(data.upcoming ?? [])],
                now,
              ),
            );
          } catch {
            toast.error(
              "Couldn’t schedule lock-screen rituals. Open nohmi when your ritual is due to try again.",
              { id: "ritual-schedule" },
            );
          }
        }
        if (
          currentOwner.current !== owner ||
          generation.current !== epoch ||
          authorizedGeneration.current !== epoch
        )
          return;
        const content = ritualActivityContent(data.current, now);
        let instances = activity.getInstances();
        if (!content || !data.current) {
          for (const instance of instances) await instance.end("immediate");
          displayedOccurrence.current = null;
          attempted.current = null;
          return;
        }
        if (displayedOccurrence.current !== data.current.id && instances.length) {
          if (AppState.currentState !== "active") return;
          for (const instance of instances) await instance.end("immediate");
          instances = [];
        }
        displayedOccurrence.current = data.current.id;
        for (const extra of instances.slice(1)) await extra.end("immediate");
        if (instances[0]) await instances[0].update(content, new Date(data.current.expiresAt));
        else if (AppState.currentState === "active" && attempted.current !== data.current.id) {
          attempted.current = data.current.id;
          activity.start(content, "personal-os://ritual", new Date(data.current.expiresAt));
        }
      })
      .catch(() =>
        toast.error("Couldn’t update the ritual Live Activity. You can still finish it in nohmi.", {
          id: "ritual-activity",
          action: {
            label: "Retry",
            onClick: () => {
              attempted.current = null;
              void query.refetch();
            },
          },
        }),
      );
  }, [owner, query.data, query.refetch]);
  return null;
}
