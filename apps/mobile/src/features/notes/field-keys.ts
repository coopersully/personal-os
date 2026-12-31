import type { TextInputProps } from "react-native";

/** The keys a block's field does not handle by itself. */
export type FieldKeys = {
  enter: (id: string) => void;
  /** Backspace with the caret at the start. True when the page did something with it. */
  back: (id: string) => boolean;
};
export type FieldKeysOptions = { id: string; code: boolean; host: FieldKeys };

/** The iPhone keyboard: Return makes the next block, and Backspace at the start joins two. */
export function fieldKeys({
  id,
  code,
  host,
}: FieldKeysOptions): Pick<TextInputProps, "submitBehavior" | "onSubmitEditing" | "onKeyPress"> {
  return {
    submitBehavior: code ? "newline" : "submit",
    ...(!code && { onSubmitEditing: () => host.enter(id) }),
    onKeyPress: ({ nativeEvent }) => {
      if (nativeEvent.key === "Backspace") host.back(id);
    },
  };
}
