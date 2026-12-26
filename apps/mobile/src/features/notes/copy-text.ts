import * as Clipboard from "expo-clipboard";
import { actionToast } from "../../components/action-toast";

/** Copies words, and says so, because nothing on the page changes. */
export function copyText(text: string) {
  Clipboard.setStringAsync(text).then(
    () => actionToast("Copied").unseen(),
    () => actionToast("Couldn’t copy").error("Try again."),
  );
}
