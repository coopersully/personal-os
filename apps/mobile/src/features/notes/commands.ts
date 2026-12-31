import { useFocusEffect } from "expo-router";
import { useCallback, useRef, useSyncExternalStore } from "react";
import type { RowAction } from "../../components/row-action-button";
import { createListeners } from "../../lib/listeners";

/** What the open page can do, for ⌘K and the keys. Empty away from a page. */
export type PageCommands = {
  id: string;
  actions: readonly RowAction[];
  /** Makes a task from the open line. */
  task: () => void;
  /** Takes the caret out of the page before something else has the keyboard. */
  leave: () => void;
};
type Offer = PageCommands & {
  /** False for the other one of two pages side by side. */
  on: boolean;
};
let open: PageCommands | null = null;
const { notify, subscribe } = createListeners();
const read = () => open;
export const pageCommands = read;
export const usePageCommands = () => useSyncExternalStore(subscribe, read, read);

/** Offers this page's own menu to ⌘K while the page is on screen. */
export function useOfferedCommands({ id, on, actions, task, leave }: Offer) {
  const latest = useRef({ actions, task, leave });
  latest.current = { actions, task, leave };
  // The rows change with the page: Pin becomes Unpin.
  const names = actions.map((action) => `${action.id}:${action.label}`).join("|");
  useFocusEffect(
    // biome-ignore lint/correctness/useExhaustiveDependencies: the names stand for the actions.
    useCallback(() => {
      if (!on) return;
      const mine: PageCommands = {
        id,
        actions: latest.current.actions.map((action) => ({
          ...action,
          onPress: () => latest.current.actions.find((one) => one.id === action.id)?.onPress(),
        })),
        task: () => latest.current.task(),
        leave: () => latest.current.leave(),
      };
      open = mine;
      notify();
      return () => {
        if (open !== mine) return;
        open = null;
        notify();
      };
    }, [id, on, names]),
  );
}
