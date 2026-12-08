import { usePathname } from "expo-router";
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
  const background = t.dark ? "#fafafa" : "#202024";
  const foreground = t.dark ? "#202024" : "#fafafa";
  return (
    <Toaster
      fullWindowOverlay={
        !editor || pathname === "/finance-transaction-edit" || pathname === "/finance-budget-edit"
      }
      theme={t.dark ? "light" : "dark"}
      position="top-center"
      offset={insets.top + spacing.md}
      // One toast at a time: a newer outcome replaces the last instead of piling up.
      visibleToasts={1}
      gap={spacing.sm}
      duration={5000}
      closeButton
      autoWiggleOnUpdate="never"
      icons={{
        success: <Icon name="save" size={22} color={foreground} />,
        error: <Icon name="attention" size={22} color={t.dark ? "#ba2944" : "#ff8190"} />,
        warning: <Icon name="attention" size={22} color={foreground} />,
        info: <Icon name="attention" size={22} color={foreground} />,
      }}
      toastOptions={{
        style: {
          backgroundColor: background,
          borderRadius: radius.panel,
          borderWidth: 1,
          borderColor: t.dark ? "#dad8d3" : "#626268",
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
          minHeight: 36,
        },
        titleStyle: {
          color: foreground,
          fontSize: 15,
          fontWeight: "600",
          flexGrow: 1,
          flexShrink: 1,
        },
        descriptionStyle: { color: foreground, fontSize: 14, width: "100%", opacity: 0.8 },
        buttonsStyle: { marginTop: 0, flexDirection: "row", gap: spacing.sm },
        actionButtonStyle: {
          minHeight: 36,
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
