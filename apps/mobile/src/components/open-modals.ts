import { useEffect, useState, useSyncExternalStore } from "react";
import { Keyboard } from "react-native";

/** iOS refuses to present anything while a sheet is still sliding away. */
export const modalLeaveMs = 600;

let open = 0;
const listeners = new Set<() => void>();
const change = (by: number) => {
  open += by;
  for (const listener of listeners) listener();
};
const subscribe = (listener: () => void) => {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
};

/** Counts one open modal until the returned function is called and it has finished leaving. */
export function trackModal() {
  change(1);
  return () => {
    setTimeout(() => change(-1), modalLeaveMs);
  };
}

/** Asked once, from a gesture. */
export const anyModalOpen = () => open > 0;

/** Whether a modal is open or the person is typing, so nothing may open by itself. */
export function useOccupied() {
  const modal = useSyncExternalStore(
    subscribe,
    () => open > 0,
    () => false,
  );
  const [typing, setTyping] = useState(false);
  useEffect(() => {
    const show = Keyboard.addListener("keyboardWillShow", () => setTyping(true));
    const hide = Keyboard.addListener("keyboardDidHide", () => setTyping(false));
    return () => {
      show.remove();
      hide.remove();
    };
  }, []);
  return modal || typing;
}
