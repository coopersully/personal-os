import { usePathname } from "expo-router";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { Toaster } from "sonner-native";
import { spacing } from "../theme";

/** One active default-channel host, including above native record editor sheets. */
export function AppToaster({ editor = false }: { editor?: boolean }) {
  const insets = useSafeAreaInsets();
  const pathname = usePathname();
  const inEditor =
    pathname === "/task-editor" ||
    pathname === "/task-container" ||
    pathname === "/finance-transaction-edit" ||
    pathname === "/finance-budget-edit";
  if (editor !== inEditor) return null;
  return (
    <Toaster
      fullWindowOverlay={
        !editor || pathname === "/finance-transaction-edit" || pathname === "/finance-budget-edit"
      }
      theme="dark"
      position="top-center"
      offset={insets.top + spacing.md}
      enableStacking
      visibleToasts={3}
      gap={spacing.sm}
      duration={3000}
      closeButton={false}
      swipeToDismissDirection="up"
      autoWiggleOnUpdate="never"
    />
  );
}
