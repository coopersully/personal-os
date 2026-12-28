import type { RefObject } from "react";
import type { TextInputInstance, TextInputProps } from "react-native";

/** The keys a block's field does not handle by itself. */
export type FieldKeys = {
  enter: (id: string) => void;
  /** Backspace with the caret at the start. True when the page did something with it. */
  back: (id: string) => boolean;
  /** A key from a keyboard with all of them. True when the page used it. */
  key: (id: string, key: PressedKey) => boolean;
  /** Something was pasted that is more than one line of words. True when the page took it. */
  pasted: (id: string, copied: { html: string; text: string }) => boolean;
};
export type PressedKey = {
  key: string;
  shift: boolean;
  alt: boolean;
  command: boolean;
  start: number;
  end: number;
  length: number;
  /** The field shows one line, so Up and Down leave it. */
  single: boolean;
};
export type FieldKeysOptions = { id: string; text: string; code: boolean; host: FieldKeys };

/** The iPhone keyboard: Return makes the next block, and Backspace at the start joins two. */
export function useFieldKeys(
  _field: RefObject<TextInputInstance | null>,
  { id, code, host }: FieldKeysOptions,
): Pick<TextInputProps, "submitBehavior" | "onSubmitEditing" | "onKeyPress"> {
  return {
    submitBehavior: code ? "newline" : "submit",
    ...(!code && { onSubmitEditing: () => host.enter(id) }),
    onKeyPress: ({ nativeEvent }) => {
      if (nativeEvent.key === "Backspace") host.back(id);
    },
  };
}
