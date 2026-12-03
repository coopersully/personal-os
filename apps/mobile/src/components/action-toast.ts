import { toast } from "sonner-native";

/** Keep native action feedback tied to the short action title. */
export function actionToast(title: string) {
  return {
    error(description: string) {
      return toast.error(title, { description });
    },
  };
}
