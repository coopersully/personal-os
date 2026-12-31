import type { Note, NoteView, UpdateNoteInput } from "@personal-os/domain";
import { useRef, useState } from "react";
import { useAuth } from "../auth/context";

type Views = Partial<NoteView> | undefined;
type Make = (view: Views) => NoteView;

/**
 * Changes a collection's views one after another. Each shows at once, and is sent on top of what the
 * server has by then, so two quick changes, or one from another device, both stay.
 */
export function useViewChanges(
  id: string,
  page: Note | null,
  onChange: (input: UpdateNoteInput) => Promise<Note | null>,
) {
  const api = useAuth().session.api();
  const [waiting, setWaiting] = useState<readonly Make[]>([]);
  const queue = useRef(waiting);
  const sending = useRef<Promise<boolean> | null>(null);
  const saved = useRef(page);
  saved.current = page;
  const put = (next: readonly Make[]) => {
    queue.current = next;
    setWaiting(next);
  };
  const made = (from: Views, changes: readonly Make[]) =>
    changes.reduce<Views>((view, make) => make(view), from);
  const send = async () => {
    while (queue.current.length) {
      const changes = queue.current;
      // Without an answer the change is made on what is shown, and sending it says what is wrong.
      const now = saved.current && (await api.getNote(id).catch(() => saved.current));
      const view = made(now?.view, changes) as NoteView;
      // Left out, a name would stay. None means that the view goes by its layout again.
      const kept = await onChange({ view: { ...view, name: view.name ?? null } });
      if (!kept) {
        put([]);
        return false;
      }
      saved.current = kept;
      // The page draws what was saved before the change on top of it goes. Making it twice is the same.
      await new Promise((drawn) => setTimeout(drawn));
      put(queue.current.slice(changes.length));
    }
    return true;
  };
  return {
    view: made(page?.view, waiting),
    /** Resolves to whether it was saved. */
    change: (make: Make) => {
      put([...queue.current, make]);
      sending.current ??= send().finally(() => {
        sending.current = null;
      });
      return sending.current;
    },
  };
}
