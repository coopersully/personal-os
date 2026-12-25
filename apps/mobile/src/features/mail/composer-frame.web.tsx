import { useEffect, useRef } from "react";
import type { ComposerFrameProps } from "./composer-frame";
import { holdMailKeys } from "./keyboard";

export type { ComposerFrameProps } from "./composer-frame";

/**
 * The composer in the browser: an inline region beside the list or conversation that opened it,
 * not an overlay. While it is open the reader's `j`/`k`/Escape keys are held, so a key can never
 * move to another conversation and discard what is being written; Escape asks to close it.
 * Opening moves focus to the first empty field (the message, for a reply), and closing returns it
 * to whatever had it before, such as the Reply control, when that is still on the page. The region
 * is not modal and traps nothing: Tab leaves it like any other part of the page.
 */
export function ComposerFrame({
  title,
  dismissible,
  onRequestClose,
  children,
}: ComposerFrameProps) {
  const close = useRef(onRequestClose);
  close.current = onRequestClose;
  const region = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const release = holdMailKeys();
    const document = globalThis.document;
    const before = document?.activeElement as HTMLElement | null | undefined;
    const fields = [
      ...(region.current?.querySelectorAll<HTMLInputElement | HTMLTextAreaElement>(
        "input:not([disabled]):not([type=hidden]), textarea:not([disabled])",
      ) ?? []),
    ];
    (fields.find((field) => !field.value) ?? fields[0])?.focus();
    const listener = (event: KeyboardEvent) => {
      if (event.key !== "Escape" || event.metaKey || event.ctrlKey || event.altKey) return;
      event.preventDefault();
      close.current();
    };
    document?.addEventListener("keydown", listener);
    return () => {
      release();
      document?.removeEventListener("keydown", listener);
      if (before && before !== document?.body && before.isConnected) before.focus();
    };
  }, []);
  // A refresh or a closed tab passes no guard of ours, so the browser asks about unsaved text.
  useEffect(() => {
    if (dismissible) return;
    const page = globalThis.window;
    const ask = (event: BeforeUnloadEvent) => event.preventDefault();
    page?.addEventListener("beforeunload", ask);
    return () => page?.removeEventListener("beforeunload", ask);
  }, [dismissible]);
  return (
    <div
      ref={region}
      role="dialog"
      aria-label={title}
      className="flex min-h-0 min-w-0 flex-1 flex-col"
    >
      {children}
    </div>
  );
}
