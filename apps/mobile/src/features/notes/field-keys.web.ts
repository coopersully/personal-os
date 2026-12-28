import { type RefObject, useEffect, useRef } from "react";
import type { TextInputInstance, TextInputProps } from "react-native";
import type { FieldKeysOptions } from "./field-keys";
import { useFitHeight } from "./fit-height";

export type { FieldKeys, FieldKeysOptions, PressedKey } from "./field-keys";

type KeyEvent = {
  preventDefault: () => void;
  nativeEvent: KeyboardEvent;
};

/** On a Mac, Control with a letter moves the caret and belongs to the field. */
const apple = () => /Mac|iPhone|iPad/.test(navigator.platform);

/** A browser's keyboard. The page is asked about each key before the field gets it. */
export function useFieldKeys(
  field: RefObject<TextInputInstance | null>,
  options: FieldKeysOptions,
): Pick<TextInputProps, "onKeyPress"> {
  const latest = useRef(options);
  latest.current = options;
  const area = () => field.current as unknown as HTMLTextAreaElement | null;
  useFitHeight(field, options.text);
  // biome-ignore lint/correctness/useExhaustiveDependencies: the field is the same for its whole life.
  useEffect(() => {
    const element = area();
    const paste = (event: ClipboardEvent) => {
      const { id, code, host } = latest.current;
      const copied = event.clipboardData;
      if (code || !copied) return;
      const taken = host.pasted(id, {
        html: copied.getData("text/html"),
        text: copied.getData("text/plain"),
      });
      if (taken) event.preventDefault();
    };
    element?.addEventListener("paste", paste);
    return () => element?.removeEventListener("paste", paste);
  }, []);
  return {
    onKeyPress: (event) => {
      const press = event as unknown as KeyEvent;
      const { key, shiftKey, altKey, metaKey, ctrlKey, isComposing, keyCode } = press.nativeEvent;
      const element = area();
      // While an input method is choosing a character, its keys are its own.
      // Safari sends the Return that ends it afterwards, marked only by this code.
      if (!element || isComposing || keyCode === 229) return;
      const { id, code, host } = latest.current;
      const { selectionStart: start, selectionEnd: end, value } = element;
      const line = Number.parseFloat(getComputedStyle(element).lineHeight) || 25;
      const used =
        host.key(id, {
          key,
          shift: shiftKey,
          alt: altKey,
          command: apple() ? metaKey : ctrlKey,
          start,
          end,
          length: value.length,
          single: element.scrollHeight < line * 1.8,
        }) ||
        (key === "Backspace" && start === 0 && end === 0 && host.back(id));
      if (used) press.preventDefault();
      else if (key === "Enter" && !shiftKey && !code) {
        press.preventDefault();
        host.enter(id);
      }
    },
  };
}
