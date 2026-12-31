import { createListeners } from "../../lib/listeners";

export type Pane = "main" | "beside";
/** The pages on screen, and the one the person is in, while two of them stand side by side. */
export type Panes = { main: string; beside: string | null; active: Pane };

let open: Panes | null = null;
const { notify, subscribe } = createListeners();
export const panes = {
  subscribe,
  read: () => open,
  show(next: Panes | null) {
    open = next;
    notify();
  },
  enter(active: Pane) {
    if (!open || open.active === active) return;
    open = { ...open, active };
    notify();
  },
};
