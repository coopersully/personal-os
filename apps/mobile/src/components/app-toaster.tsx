import { colorRoles } from "@personal-os/design-tokens/native";
import { usePathname } from "expo-router";
import { isValidElement, type PropsWithChildren, useEffect } from "react";
import { Platform, useWindowDimensions } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { FullWindowOverlay } from "react-native-screens";
import { Toaster } from "sonner-native";
import { radius, spacing, touchTarget, useTheme } from "../theme";
import { dismissToast, type ToastId, useNoticesKept } from "./action-toast";
import { useFormKeyboardOffset } from "./forms/form-save";
import { Icon } from "./icons";
import { captureGap, captureSize, hasWorkspaceDock } from "./workspace-clearance";

/** Notices stop growing here, so the largest text still leaves room for the page. */
const maxNoticeText = 1.6;
/** How long a plain outcome stays on a phone, where it lies over the page. */
export const briefToastMs = 3000;
/** The icon row at the bottom of a workspace. */
const dockRow = 56;
/**
 * The round button or a form's Save, with the space around it. A notice on a phone rests above it,
 * where it covers no title, menu, Back or Close.
 */
const buttonRow = captureGap + captureSize + spacing.sm;

/**
 * The layer above every sheet. The library's own overlay tells VoiceOver that nothing else is on
 * screen; this one leaves the page beneath it reachable.
 */
export function ToastOverlay({ children }: PropsWithChildren) {
  return (
    <FullWindowOverlay unstable_accessibilityContainerViewIsModal={false}>
      {children}
    </FullWindowOverlay>
  );
}

type Shown = { variant?: string; action?: unknown; cancel?: unknown; duration?: number };

/**
 * Ends a plain outcome after three seconds. An error, a notice with a button, work in progress and
 * a notice with its own time keep theirs.
 */
export function BriefToast({ toastId, children }: PropsWithChildren<{ toastId: ToastId }>) {
  const shown: Shown = isValidElement<Shown>(children) ? children.props : {};
  const plain =
    (shown.variant === "success" || shown.variant === "info") &&
    !shown.action &&
    !shown.cancel &&
    shown.duration === undefined;
  useEffect(() => {
    if (!plain) return;
    const timer = setTimeout(() => dismissToast(toastId), briefToastMs);
    return () => clearTimeout(timer);
  }, [plain, toastId]);
  return children;
}

/** One active default-channel host, including above native record editor sheets. */
export function AppToaster({ editor = false }: { editor?: boolean }) {
  const t = useTheme();
  const insets = useSafeAreaInsets();
  const pathname = usePathname();
  const keyboard = useFormKeyboardOffset(Platform.OS !== "web");
  const { height, fontScale } = useWindowDimensions();
  // A notice reports; it never takes over the page. Its words keep to a third of the screen.
  const line = 20 * Math.min(maxNoticeText, Math.max(1, fontScale));
  const lines = Math.max(2, Math.floor((height / 3 - spacing.sm * 2 - touchTarget) / line));
  const kept = useNoticesKept();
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
  const overlay =
    !editor || pathname === "/finance-transaction-edit" || pathname === "/finance-budget-edit";
  const web = Platform.OS === "web";
  return (
    <Toaster
      fullWindowOverlay={overlay}
      {...(Platform.OS === "ios" && overlay ? { ToasterOverlayWrapper: ToastOverlay } : {})}
      {...(web ? {} : { ToastWrapper: BriefToast })}
      theme={t.dark ? "light" : "dark"}
      position={web ? "top-center" : "bottom-center"}
      // Across a desktop window a notice stays the width of its words, clear of the page title.
      style={Platform.OS === "web" ? { maxWidth: 480, marginHorizontal: "auto" } : undefined}
      // In a browser, notices stay above the account recovery screen, whose only feedback they are.
      // Their layer is no wider than a notice, so the title row beside one still takes clicks.
      positionerStyle={
        Platform.OS === "web"
          ? { zIndex: 200, maxWidth: 480, left: 0, right: 0, marginHorizontal: "auto" }
          : undefined
      }
      offset={
        web
          ? insets.top + spacing.md
          : buttonRow +
            // An open keyboard covers the dock and the home indicator.
            (keyboard ||
              Math.max(insets.bottom, spacing.lg) + (hasWorkspaceDock(pathname) ? dockRow : 0))
      }
      // One notice at a time: a newer outcome replaces the last instead of piling up.
      // A message waiting to send keeps its Undo, so others show beside it for those seconds.
      visibleToasts={kept ? 20 : 1}
      gap={spacing.sm}
      duration={5000}
      maxFontSizeMultiplier={maxNoticeText}
      closeButton
      autoWiggleOnUpdate="never"
      icons={{
        success: <Icon name="save" size={22} color={foreground} />,
        error: <Icon name="attention" size={22} color={inverse.destructive} />,
        warning: <Icon name="attention" size={22} color={foreground} />,
        // Plain news is not a problem, so its words stand alone. The library shows both plain and
        // info notices with this one.
        info: null,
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
          lineHeight: 20,
          maxHeight: lines * line,
          fontWeight: "600",
          flexGrow: 1,
          flexShrink: 1,
        },
        descriptionStyle: {
          color: foreground,
          fontSize: 14,
          lineHeight: 20,
          maxHeight: Math.max(2, lines - 2) * line,
          width: "100%",
        },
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
