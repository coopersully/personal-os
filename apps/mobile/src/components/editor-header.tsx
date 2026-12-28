import { Platform } from "react-native";
import { EditorClose } from "./editor-close";
import { icons } from "./icons";
import type { RowAction } from "./row-action-button";
import { RowActions } from "./row-actions";

/** The theme colors a header action may take; pass the screen's `useTheme()` value. */
type ActionTheme = { destructive: string };
/** The bar hands its controls its own tint, which follows the sky behind a picture. */
type BarItem = { tintColor?: unknown };
const barColor = (item?: BarItem) =>
  typeof item?.tintColor === "string" ? item.tintColor : undefined;
type StackTheme = { dark: boolean; ink: string; canvas: string };

/**
 * The one set of screen options for every native stack. The bar's interface style follows
 * the app theme, so its glass controls and their labels match in light and dark on every
 * stack; a stack that omits it draws light glass under a dark theme. On iPhone the bar lies over the
 * page, which `belowSystemHeader` keeps clear of it, and `systemHeaderBackground` blurs what passes
 * behind.
 */
export function stackChromeOptions(theme: StackTheme) {
  return {
    headerTintColor: theme.ink,
    statusBarStyle: theme.dark ? ("light" as const) : ("dark" as const),
    headerUserInterfaceStyle: theme.dark ? ("dark" as const) : ("light" as const),
    ...(Platform.OS === "ios"
      ? {
          headerTransparent: true,
          headerStyle: { backgroundColor: "transparent" },
          // iOS would add a blur of its own over this one.
          scrollEdgeEffects: { top: "hidden" as const },
        }
      : { headerStyle: { backgroundColor: theme.canvas } }),
    contentStyle: { backgroundColor: theme.canvas },
    headerShadowVisible: false,
    headerBackButtonDisplayMode: "minimal" as const,
  };
}
type DismissAction = { label: string; onPress: () => void; disabled?: boolean };

/**
 * The one way a stack screen declares its Close, Cancel, Back or Done.
 *
 * On iPhone, closing or cancelling is an X at the top right (Cooper, December 23, 2026), and a
 * screen that also has record actions uses `editorOppositeActionsOptions` to put
 * them opposite. Back is the system's arrow at the leading edge, as on every pushed screen, and
 * Done keeps its word there.
 *
 * On iOS the control is a native bar item: UIKit owns its glass, intrinsic label width,
 * Dynamic Type and disabled appearance, and keeps the title centered. Never pass a custom
 * view as `headerLeft` on iOS; the bar wraps it in a second glass capsule sized for an icon.
 */
export function editorDismissOptions(action: DismissAction) {
  if (Platform.OS === "ios" && (action.label === "Close" || action.label === "Cancel"))
    return {
      headerBackVisible: false,
      headerLeft: undefined,
      unstable_headerLeftItems: undefined,
      headerRight: () => <EditorClose {...action} icon="cancel" />,
      unstable_headerRightItems: () => [
        {
          type: "button" as const,
          ...action,
          accessibilityLabel: action.label,
          icon: { type: "image" as const, source: icons.cancel },
        },
      ],
    };
  return {
    headerLeft: () => <EditorClose {...action} />,
    ...(Platform.OS === "ios" && {
      unstable_headerLeftItems: () => [
        {
          type: "button" as const,
          ...action,
          ...(action.label === "Back" && {
            accessibilityLabel: action.label,
            // UIKit's own back arrow: the bar draws the same one on a pushed screen.
            icon: { type: "sfSymbol" as const, name: "chevron.backward" as const },
          }),
        },
      ],
    }),
  };
}

/**
 * The record actions of a stack screen: nothing for no actions (never an empty
 * glass circle), one native icon button for one action, and the shared ellipsis menu for
 * several. The menu stays a hosted control because its semantic-color glyphs are not
 * template images a native bar menu could tint. A destructive action stays red in every
 * form, so the theme is required rather than optional.
 */
export function editorActionsOptions(
  label: string,
  actions: readonly RowAction[],
  theme: ActionTheme,
) {
  const [only] = actions;
  if (!only)
    return {
      headerRight: undefined,
      ...(Platform.OS === "ios" && { unstable_headerRightItems: undefined }),
    };
  if (actions.length === 1) return editorActionOptions(only, theme);
  return {
    headerRight: (item?: BarItem) => (
      <RowActions placement="header" label={label} color={barColor(item)} actions={actions} />
    ),
    ...(Platform.OS === "ios" && { unstable_headerRightItems: undefined }),
  };
}

/** Record actions for a screen that also dismisses: opposite the X on iPhone, trailing elsewhere. */
export function editorOppositeActionsOptions(
  label: string,
  actions: readonly RowAction[],
  theme: ActionTheme,
) {
  const options = editorActionsOptions(label, actions, theme);
  if (Platform.OS !== "ios") return options;
  return {
    headerLeft: options.headerRight,
    unstable_headerLeftItems: options.unstable_headerRightItems,
  };
}

/** Single header actions use the same native bar-item sizing and material as dismissal. */
export function editorActionOptions(action: RowAction, theme: ActionTheme) {
  return {
    headerRight: (item?: BarItem) => (
      <RowActions
        placement="header"
        label={action.label}
        color={barColor(item)}
        actions={[action]}
      />
    ),
    ...(Platform.OS === "ios" && {
      unstable_headerRightItems: () => [
        {
          type: "button" as const,
          label: action.label,
          accessibilityLabel: action.label,
          icon: { type: "image" as const, source: icons[action.icon] },
          disabled: action.disabled,
          ...(action.destructive && { tintColor: theme.destructive }),
          onPress: action.onPress,
        },
      ],
    }),
  };
}
