import { usePreventRemove } from "expo-router";
import { useEffect, useRef, useState } from "react";
import { leavePage } from "../shell/leave-page";
import type { ComposerFrameProps } from "./composer-frame";
import { holdMailKeys } from "./keyboard";

export type { ComposerFrameProps } from "./composer-frame";

/**
 * The composer in the browser: an inline region beside the list or conversation that opened it,
 * not an overlay. While it is open the reader's `j`/`k`/Escape keys are held, so a key can never
 * move to another conversation and discard what is being written; Escape asks to close it.
 * Opening moves focus to the first field still to fill (the message, for a reply), and closing returns it
 * to whatever had it before, such as the Reply control, when that is still on the page. The region
 * is not modal and traps nothing: Tab leaves it like any other part of the page.
 */
export function ComposerFrame({
  title,
  dismissible,
  onRequestClose,
  children,
}: ComposerFrameProps) {
  const [leaving, setLeaving] = useState(false);
  // Browser traversal restores a stack snapshot. Expo restores the original history
  // position if we decline, and repeat applies exactly the requested traversal.
  usePreventRemove(!dismissible && !leaving, ({ data, repeat }) => {
    const proceed = () => {
      setLeaving(true);
      repeat();
    };
    // Direct actions (including discard) have already passed through the composer.
    if (
      data.action.type === "RESET" ||
      data.action.type === "GO_BACK" ||
      data.action.type === "POP"
    )
      leavePage(proceed);
    else proceed();
  });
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
    // Cc is optional, so a reply that leaves it empty starts in the message.
    const start =
      fields.find((field) => !field.value && field.getAttribute("aria-label") !== "Cc") ??
      fields[0];
    start?.focus();
    // A menu that opened this gives focus back to its button as it closes.
    const again = setTimeout(() => {
      if (document?.activeElement === before || document?.activeElement === document?.body)
        start?.focus();
    }, 60);
    const listener = (event: KeyboardEvent) => {
      if (event.key !== "Escape" || event.metaKey || event.ctrlKey || event.altKey) return;
      if (
        event.target instanceof HTMLElement &&
        event.target.matches("input, textarea") &&
        !region.current?.contains(event.target)
      )
        return;
      event.preventDefault();
      close.current();
    };
    document?.addEventListener("keydown", listener);
    return () => {
      clearTimeout(again);
      release();
      document?.removeEventListener("keydown", listener);
      if (before && before !== document?.body && before.isConnected) before.focus();
    };
  }, []);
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
