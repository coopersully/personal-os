import {
  type ComponentRef,
  Fragment,
  type PropsWithChildren,
  type ReactNode,
  useEffect,
  useRef,
  useState,
} from "react";
import {
  AccessibilityInfo,
  Animated,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  useWindowDimensions,
  View,
  type ViewStyle,
} from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { motion, spacing, useTheme } from "../theme";
import { Icon, type IconName } from "./icons";
import { Modal } from "./modal";
import { motionIsStill, settle } from "./motion";
import { modalLeaveMs } from "./open-modals";

export type DropdownItem = {
  id: string;
  label: string;
  icon?: IconName | undefined;
  /** A picture in place of the icon, such as a person's photo. */
  leading?: ReactNode;
  /** One of several values, or one of several switches. Leave it out for an action. */
  choice?: "radio" | "checkbox";
  selected?: boolean;
  disabled?: boolean | undefined;
  destructive?: boolean | undefined;
  /** The menu stays open, so several things can be switched. */
  stays?: boolean;
  onPress: () => void;
};
/** Groups are parted by a hairline. A title names the value its rows set. */
export type DropdownGroup = { id: string; title?: string; items: readonly DropdownItem[] };

/** Where a menu opens from, in the window. */
export type Anchor = { x: number; y: number; width: number; height: number };
type PressEvent = {
  nativeEvent?: { pageX?: number; pageY?: number; screenX?: number; screenY?: number };
};

/**
 * A page inside a sheet measures itself from the sheet's corner, but the menu covers the screen.
 * A touch knows both, so the difference is how far down the sheet starts.
 */
function sheetOffset({ nativeEvent }: PressEvent = {}) {
  const { pageX, pageY, screenX, screenY } = nativeEvent ?? {};
  if (Platform.OS === "web" || pageX === undefined || pageY === undefined) return { x: 0, y: 0 };
  return { x: (screenX ?? pageX) - pageX, y: (screenY ?? pageY) - pageY };
}
/** Opens a menu where a finger rests, for a row that is held. */
export function touchAnchor(event: PressEvent = {}): Anchor {
  const offset = sheetOffset(event);
  return {
    x: (event.nativeEvent?.pageX ?? 0) + offset.x,
    y: (event.nativeEvent?.pageY ?? 0) + offset.y,
    width: 0,
    height: 0,
  };
}

export const dropdownRow = 48;
export const dropdownRadius = 20;
const edge = 12;
const gap = 6;
const pad = 6;
const maxText = 2;

/** Below the trigger, or above it when only there it has room; lined up with its nearer side. */
export function dropdownPlace(
  anchor: Anchor,
  tall: number,
  /** The widest the menu gets. */
  wide: number,
  window: { width: number; height: number },
  insets: { top: number; bottom: number; left: number; right: number },
) {
  const top = insets.top + edge;
  const bottom = window.height - insets.bottom - edge;
  const under = Math.max(top, anchor.y + anchor.height + gap);
  const over = Math.min(bottom, anchor.y - gap);
  const below = bottom - under;
  const above = over - top;
  const up = tall > below && above > below;
  const right = anchor.x + anchor.width / 2 >= window.width / 2;
  // As far in from one side as still leaves the widest menu whole at the other.
  const from = (side: number, near: number, far: number) =>
    Math.max(near + edge, Math.min(side, window.width - far - edge - wide));
  return {
    up,
    right,
    maxHeight: Math.max(dropdownRow * 2, up ? above : below),
    style: {
      ...(up
        ? { bottom: Math.max(insets.bottom + edge, window.height - over) }
        : { top: Math.min(under, bottom - dropdownRow * 2) }),
      ...(right
        ? { right: from(window.width - anchor.x - anchor.width, insets.right, insets.left) }
        : { left: from(anchor.x, insets.left, insets.right) }),
    } satisfies ViewStyle,
  };
}

/** The surface every menu is drawn on. */
export function DropdownSurface({ children, style }: PropsWithChildren<{ style?: ViewStyle }>) {
  const t = useTheme();
  return (
    <View
      style={[
        {
          borderRadius: dropdownRadius,
          // One step above the cards it opens over: paper in light, their own grey in dark.
          backgroundColor: t.dark ? t.surface : t.canvas,
          borderWidth: StyleSheet.hairlineWidth,
          borderColor: t.line,
          boxShadow: `0px 10px 32px rgba(0,0,0,${t.dark ? 0.5 : 0.18})`,
        },
        style,
      ]}
    >
      {children}
    </View>
  );
}

/**
 * The app's one menu. It opens at `anchor` and covers the page until it is dismissed. What was picked
 * runs once the menu has left, because iOS drops a sheet that opens while another is closing.
 */
export function DropdownMenu({
  anchor,
  label,
  groups,
  onClose,
  onClosed,
}: {
  anchor: Anchor | null;
  label: string;
  groups: readonly DropdownGroup[];
  onClose: () => void;
  /** The menu has left the screen, before a picked action runs. */
  onClosed?: () => void;
}) {
  const t = useTheme();
  const window = useWindowDimensions();
  const insets = useSafeAreaInsets();
  const [shown] = useState(() => new Animated.Value(0));
  const [last, setLast] = useState(anchor);
  if (anchor && anchor !== last) setLast(anchor);
  const first = useRef<ComponentRef<typeof Pressable>>(null);
  const scroll = useRef<ComponentRef<typeof ScrollView>>(null);
  const leaving = useRef<{ action: (() => void) | undefined } | null>(null);
  const open = anchor !== null;

  useEffect(() => {
    if (!open) return;
    if (motionIsStill()) return shown.setValue(1);
    shown.setValue(0);
    Animated.timing(shown, {
      toValue: 1,
      duration: motion.leave,
      easing: settle,
      useNativeDriver: Platform.OS !== "web",
    }).start();
  }, [open, shown]);

  /** Runs once, from whichever comes first: iOS saying the menu is gone, or the longest it takes. */
  function left() {
    const now = leaving.current;
    if (!now) return;
    leaving.current = null;
    onClosed?.();
    now.action?.();
  }
  function close(action?: () => void) {
    if (leaving.current) return;
    const mine = { action };
    leaving.current = mine;
    const leave = () => {
      onClose();
      if (Platform.OS === "web") left();
    };
    // Also covers a menu whose row left the page meanwhile, which iOS never reports as gone.
    setTimeout(() => {
      if (leaving.current === mine) left();
    }, modalLeaveMs);
    if (motionIsStill()) return leave();
    Animated.timing(shown, {
      toValue: 0,
      duration: motion.feedback,
      useNativeDriver: Platform.OS !== "web",
    }).start(leave);
  }

  const visible = groups.filter((group) => group.items.length);
  const scale = Math.min(window.fontScale, maxText);
  const tall =
    pad * 2 +
    visible.reduce(
      (sum, { title, items }) =>
        sum + (title ? 34 * scale : 0) + items.length * Math.max(dropdownRow, 26 * scale + 22) + 13,
      0,
    );
  const wide = Math.min(
    window.width - insets.left - insets.right - edge * 2,
    300 * Math.min(scale, 1.3),
  );
  const place = last && dropdownPlace(last, tall, wide, window, insets);
  const firstId = visible.flatMap(({ items }) => items).find((item) => !item.disabled)?.id;
  // Every row keeps the icon column when any of them has one, so the words line up.
  const pictured = visible.some(({ items }) => items.some((item) => item.icon || item.leading));
  return (
    <Modal
      visible={open}
      transparent
      animationType="none"
      onRequestClose={() => close()}
      onDismiss={left}
      onShow={() => {
        if (Platform.OS !== "web" && first.current)
          AccessibilityInfo.sendAccessibilityEvent?.(first.current, "focus");
      }}
    >
      <View style={{ flex: 1 }} onAccessibilityEscape={() => close()}>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Close menu"
          onPress={() => close()}
          style={StyleSheet.absoluteFill}
        />
        {place && (
          <Animated.View
            accessibilityViewIsModal
            onAccessibilityEscape={() => close()}
            style={[
              {
                position: "absolute",
                minWidth: Math.min(220, wide),
                maxWidth: wide,
                transformOrigin: `${place.right ? "right" : "left"} ${place.up ? "bottom" : "top"}`,
                opacity: shown,
                transform: [
                  { scale: shown.interpolate({ inputRange: [0, 1], outputRange: [0.92, 1] }) },
                ],
              },
              place.style,
            ]}
          >
            <DropdownSurface>
              <ScrollView
                ref={scroll}
                bounces={false}
                keyboardShouldPersistTaps="handled"
                accessibilityRole={Platform.OS === "web" ? undefined : "menu"}
                accessibilityLabel={label}
                style={{ maxHeight: place.maxHeight, borderRadius: dropdownRadius, flexGrow: 0 }}
                contentContainerStyle={{ paddingVertical: pad }}
              >
                {visible.map((group, index) => (
                  <Fragment key={group.id}>
                    {index > 0 && (
                      <View
                        style={{
                          height: StyleSheet.hairlineWidth,
                          backgroundColor: t.line,
                          marginVertical: pad,
                        }}
                      />
                    )}
                    {group.title && (
                      <Text
                        accessibilityRole="header"
                        maxFontSizeMultiplier={maxText}
                        style={{
                          color: t.secondary,
                          fontSize: 13,
                          fontWeight: "500",
                          paddingHorizontal: spacing.lg,
                          paddingTop: spacing.sm,
                          paddingBottom: spacing.xs,
                        }}
                      >
                        {group.title}
                      </Text>
                    )}
                    {group.items.map((item) => (
                      <Row
                        key={item.id}
                        item={item}
                        pictured={pictured}
                        rowRef={item.id === firstId ? first : undefined}
                        onPress={() => (item.stays ? item.onPress() : close(item.onPress))}
                        // A long list opens at the value that is set.
                        onPlace={(y) => {
                          if (item.selected && y + dropdownRow > place.maxHeight)
                            scroll.current?.scrollTo({ y: y - dropdownRow * 2, animated: false });
                        }}
                      />
                    ))}
                  </Fragment>
                ))}
              </ScrollView>
            </DropdownSurface>
          </Animated.View>
        )}
      </View>
    </Modal>
  );
}

function Row({
  item,
  pictured,
  rowRef,
  onPress,
  onPlace,
}: {
  item: DropdownItem;
  pictured: boolean;
  rowRef: React.Ref<ComponentRef<typeof Pressable>> | undefined;
  onPress: () => void;
  onPlace: (y: number) => void;
}) {
  const t = useTheme();
  const color = item.destructive ? t.destructive : t.ink;
  return (
    <Pressable
      {...(rowRef && { ref: rowRef })}
      accessibilityRole={item.choice ?? "button"}
      accessibilityLabel={item.label}
      accessibilityState={{
        disabled: !!item.disabled,
        ...(item.choice && { checked: !!item.selected }),
      }}
      disabled={!!item.disabled}
      onPress={onPress}
      onLayout={(event) => onPlace(event.nativeEvent.layout.y)}
      style={({ pressed }) => ({
        minHeight: dropdownRow,
        flexDirection: "row",
        alignItems: "center",
        gap: spacing.md,
        paddingHorizontal: spacing.lg,
        paddingVertical: 11,
        backgroundColor: pressed ? t.pressed : "transparent",
        opacity: item.disabled ? 0.4 : 1,
      })}
    >
      {pictured && (
        <View style={{ width: 24, alignItems: "center" }}>
          {item.leading ?? (item.icon && <Icon name={item.icon} size={20} color={color} />)}
        </View>
      )}
      <Text
        maxFontSizeMultiplier={maxText}
        style={{ flexGrow: 1, flexShrink: 1, color, fontSize: 17 }}
      >
        {item.label}
      </Text>
      {item.choice && (
        <View style={{ width: 20 }}>
          {item.selected && <Icon name="save" size={20} color={t.ink} />}
        </View>
      )}
    </Pressable>
  );
}

/** A control that opens a menu beside itself. `children` draws it. */
export function Dropdown({
  label,
  menuLabel = label,
  hint,
  disabled = false,
  groups,
  style,
  children,
}: PropsWithChildren<{
  /** What VoiceOver calls the control, with its value when it has one. */
  label: string;
  menuLabel?: string;
  hint?: string;
  disabled?: boolean;
  groups: readonly DropdownGroup[];
  style?: ViewStyle;
}>) {
  const trigger = useRef<ComponentRef<typeof View>>(null);
  const [anchor, setAnchor] = useState<Anchor | null>(null);
  // Long lists hold many controls, and only one that was used needs a menu.
  const [used, setUsed] = useState(false);
  return (
    <>
      <Pressable
        ref={trigger}
        accessibilityRole="button"
        accessibilityLabel={label}
        accessibilityHint={hint}
        accessibilityState={{ disabled, expanded: anchor !== null }}
        disabled={disabled}
        onPress={(event) => {
          const open = (at: Anchor) => {
            setUsed(true);
            setAnchor(at);
          };
          const offset = sheetOffset(event);
          // Without a place of its own, the menu still opens, where the finger is.
          if (!trigger.current?.measureInWindow) return open(touchAnchor(event));
          trigger.current.measureInWindow((x, y, width, height) =>
            open({ x: x + offset.x, y: y + offset.y, width, height }),
          );
        }}
        style={({ pressed }) => [style, { opacity: disabled ? 0.4 : pressed ? 0.6 : 1 }]}
      >
        {children}
      </Pressable>
      {used && (
        <DropdownMenu
          anchor={anchor}
          label={menuLabel}
          groups={groups}
          onClose={() => setAnchor(null)}
          onClosed={() => {
            if (Platform.OS !== "web" && trigger.current)
              AccessibilityInfo.sendAccessibilityEvent?.(trigger.current, "focus");
          }}
        />
      )}
    </>
  );
}
