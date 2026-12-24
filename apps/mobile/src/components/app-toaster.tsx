import { colorRoles } from "@personal-os/design-tokens/native";
import { usePathname } from "expo-router";
import { Platform } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { Toaster } from "sonner-native";
import { radius, spacing, useTheme } from "../theme";
import { Icon } from "./icons";

/** One active default-channel host, including above native record editor sheets. */
export function AppToaster({ editor = false }: { editor?: boolean }) {
  const t = useTheme();
  const insets = useSafeAreaInsets();
  const pathname = usePathname();
  const inEditor =
    pathname === "/task-editor" ||
    pathname === "/task-container" ||
    pathname === "/finance-transaction-edit" ||
    pathname === "/finance-budget-edit";
  if (editor !== inEditor) return null;
  // The toast is drawn in the opposite theme so it stands apart from the screen beneath it.
  const inverse = colorRoles[t.dark ? "light" : "dark"];
  const background = inverse.canvas;
  const foreground = inverse.foreground;
  return (
    <Toaster
      fullWindowOverlay={
        !editor || pathname === "/finance-transaction-edit" || pathname === "/finance-budget-edit"
      }
      theme={t.dark ? "light" : "dark"}
      position="top-center"
      // Across a desktop window a notice stays the width of its words, clear of the page title.
      style={Platform.OS === "web" ? { maxWidth: 480, marginHorizontal: "auto" } : undefined}
      // In a browser, notices stay above the account recovery screen, whose only feedback they are.
      // Their layer is no wider than a notice, so the title row beside one still takes clicks.
      positionerStyle={
        Platform.OS === "web"
          ? { zIndex: 200, maxWidth: 480, left: 0, right: 0, marginHorizontal: "auto" }
          : undefined
      }
      offset={insets.top + spacing.md}
      // One notice at a time: a newer outcome replaces the last instead of piling up.
      visibleToasts={1}
      gap={spacing.sm}
      duration={5000}
      closeButton
      autoWiggleOnUpdate="never"
      icons={{
        success: <Icon name="save" size={22} color={foreground} />,
        error: <Icon name="attention" size={22} color={inverse.destructive} />,
        warning: <Icon name="attention" size={22} color={foreground} />,
        info: <Icon name="attention" size={22} color={foreground} />,
      }}
      toastOptions={{
        style: {
          backgroundColor: background,
          borderRadius: radius.panel,
          paddingVertical: spacing.sm,
          paddingLeft: spacing.md,
          paddingRight: spacing.sm,
          shadowColor: "#000000",
          shadowOpacity: 0.2,
          shadowRadius: 12,
          shadowOffset: { width: 0, height: 4 },
        },
        // A short title and its action share one line; a description takes the full width below.
        toastContentStyle: { gap: spacing.md, alignItems: "center" },
        textContainerStyle: {
          flexDirection: "row",
          flexWrap: "wrap",
          alignItems: "center",
          alignContent: "center",
          columnGap: spacing.md,
          rowGap: 2,
          minHeight: 44,
        },
        titleStyle: {
          color: foreground,
          fontSize: 15,
          fontWeight: "600",
          flexGrow: 1,
          flexShrink: 1,
        },
        descriptionStyle: { color: foreground, fontSize: 14, width: "100%" },
        buttonsStyle: { marginTop: 0, flexDirection: "row", gap: spacing.sm },
        actionButtonStyle: {
          minHeight: 44,
          minWidth: 64,
          alignItems: "center",
          justifyContent: "center",
          borderWidth: 0,
          paddingHorizontal: spacing.md,
          backgroundColor: foreground,
          borderRadius: radius.control,
        },
        actionButtonTextStyle: {
          color: background,
          fontWeight: "600",
          alignSelf: "center",
          textAlign: "center",
        },
      }}
    />
  );
}
