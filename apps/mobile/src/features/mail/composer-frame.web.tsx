import { useEffect, useRef } from "react";
import type { ComposerFrameProps } from "./composer-frame";
import { holdMailKeys } from "./keyboard";

export type { ComposerFrameProps } from "./composer-frame";

/**
 * The composer in the browser: an inline region beside the list or conversation that opened it,
 * not an overlay. While it is open the reader's `j`/`k`/Escape keys are held, so a key can never
 * move to another conversation and discard what is being written; Escape asks to close it.
 */
export function ComposerFrame({ title, onRequestClose, children }: ComposerFrameProps) {
  const close = useRef(onRequestClose);
  close.current = onRequestClose;
  useEffect(() => {
    const release = holdMailKeys();
    const document = globalThis.document;
    const listener = (event: KeyboardEvent) => {
      if (event.key !== "Escape" || event.metaKey || event.ctrlKey || event.altKey) return;
      event.preventDefault();
      close.current();
    };
    document?.addEventListener("keydown", listener);
    return () => {
      release();
      document?.removeEventListener("keydown", listener);
    };
  }, []);
  return (
    <div
      role="dialog"
      aria-label={title}
      className="flex min-h-0 min-w-0 flex-1 flex-col border-t md:border-t-0 md:border-l"
    >
      {children}
    </div>
  );
}
