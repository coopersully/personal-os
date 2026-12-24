import type { ReactNode } from "react";
import { useEffect, useSyncExternalStore } from "react";
import { Text, View } from "react-native";

type Params = { id?: string; kind?: string; listId?: string };
let current: Params | null = null;
const listeners = new Set<() => void>();
function navigate(next: Params | null) {
  current = next;
  for (const listener of listeners) listener();
}
export const router = {
  push: ({ params }: { params: Params }) => navigate(params),
  back: () => navigate(null),
};
export function usePreviewRoute() {
  return useSyncExternalStore(
    (listener) => {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    () => current,
  );
}
/** The preview is one screen, so it always has the focus. */
export function useFocusEffect(effect: () => undefined | (() => void)) {
  useEffect(effect, [effect]);
}
export const useLocalSearchParams = usePreviewRoute;
function Screen({
  options,
}: {
  options: { title: string; headerLeft?: () => ReactNode; headerRight?: () => ReactNode };
}) {
  return (
    <View
      style={{
        flexDirection: "row",
        alignItems: "center",
        justifyContent: "space-between",
        padding: 8,
      }}
    >
      {options.headerLeft?.()}
      <Text style={{ fontWeight: "600" }}>{options.title}</Text>
      {options.headerRight?.()}
    </View>
  );
}
export const Stack = { Screen };
