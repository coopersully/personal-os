// Domain tests observe the original Sonner message and its lifecycle using their own spies.
import { toast } from "sonner-native";
export const actionToast = () => toast;
export const dismissToast = (id?: string | number) => toast.dismiss(id);
