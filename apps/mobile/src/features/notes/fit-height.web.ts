import { type RefObject, useLayoutEffect } from "react";
import type { TextInputInstance } from "react-native";

/** A browser's field keeps the height it was given, so it is given the height of its words. */
export function useFitHeight(field: RefObject<TextInputInstance | null>, text: string) {
  // biome-ignore lint/correctness/useExhaustiveDependencies: the words are what change the height.
  useLayoutEffect(() => {
    const element = field.current as unknown as HTMLTextAreaElement | null;
    if (!element) return;
    const fit = () => {
      // The row keeps its height while the field is measured, so the page does not jump.
      const row = element.parentElement;
      const kept = row?.style.minHeight ?? "";
      if (row) row.style.minHeight = `${row.offsetHeight}px`;
      element.style.height = "0px";
      element.style.height = `${element.scrollHeight}px`;
      if (row) row.style.minHeight = kept;
    };
    fit();
    window.addEventListener("resize", fit);
    return () => window.removeEventListener("resize", fit);
  }, [field, text]);
}
