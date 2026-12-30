import { Alert } from "../../components/alert";

/** Asks before a goal change or before discarding a draft. */
export function confirmChoice(choice: {
  title: string;
  message: string;
  cancel: string;
  accept: string;
  destructive?: boolean;
  onAccept: () => void;
}) {
  Alert.alert(choice.title, choice.message, [
    { text: choice.cancel, style: "cancel" },
    {
      text: choice.accept,
      style: choice.destructive ? "destructive" : "default",
      onPress: choice.onAccept,
    },
  ]);
}
