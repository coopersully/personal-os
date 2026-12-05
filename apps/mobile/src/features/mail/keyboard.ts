import { useEffect, useRef } from "react";
import { type MailKeyCommand, type MailKeyEvent, mailKeyCommand } from "./browser-state";

type KeyDocument = {
  addEventListener(type: "keydown", listener: (event: MailKeyEvent) => void): void;
  removeEventListener(type: "keydown", listener: (event: MailKeyEvent) => void): void;
};

/**
 * The browser reader's keyboard selection. Only a browser document has keys to listen to; the
 * iPhone list never enables it. The latest handler always runs, without re-subscribing.
 */
export function useMailKeyboard(
  enabled: boolean,
  /** Acts on a command and says whether it did, so an unused key keeps its default. */
  handle: (command: MailKeyCommand) => boolean,
) {
  const latest = useRef(handle);
  latest.current = handle;
  useEffect(() => {
    const document = (globalThis as { document?: KeyDocument }).document;
    if (!enabled || !document) return;
    const listener = (event: MailKeyEvent & { preventDefault?: () => void }) => {
      const command = mailKeyCommand(event);
      if (command && latest.current(command)) event.preventDefault?.();
    };
    document.addEventListener("keydown", listener);
    return () => document.removeEventListener("keydown", listener);
  }, [enabled]);
}
