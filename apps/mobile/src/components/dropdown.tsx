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
import { motion, useTheme, withAlpha } from "../theme";
import { ColorTile, type Tile } from "./color-tile";
import { Icon, type IconName } from "./icons";
import { Modal } from "./modal";
import { motionIsStill, settle } from "./motion";
import { modalLeaveMs } from "./open-modals";

export type DropdownItem = {
  id: string;
  label: string;
  /** What VoiceOver says when the label alone is too short, as on a one-word button. */
  spoken?: string | undefined;
  icon?: IconName | undefined;
  /** Draws the icon smaller, for choices that differ only in size. */
  iconScale?: number | undefined;
  /** A picture in place of the icon, such as a person's photo. */
  leading?: ReactNode;
  /** One of several values, or one of several switches. Leave it out for an action. */
  choice?: "radio" | "checkbox";
  selected?: boolean;
  /** One short line about the row, at its end, such as how a workspace is doing. */
  detail?: string | undefined;
  /** The thing's own color, or two to blend: its icon turns white on a tile. Actions have none. */
  tile?: Tile | undefined;
  /** The place the person is in, as the color its row is tinted with. */
  here?: string | undefined;
  disabled?: boolean | undefined;
  destructive?: boolean | undefined;
  /** The menu stays open, so several things can be switched. */
  stays?: boolean;
  onPress: () => void;
};
/** Groups are parted by a hairline. A title names the value its rows set. */
export type DropdownGroup = {
  id: string;
  title?: string | undefined;
  items: readonly DropdownItem[];
  /** Two to four one-word items with icons, side by side instead of in rows. */
  buttons?: boolean;
};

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

export const dropdownRow = 40;
export const dropdownRadius = 20;
const edge = 12;
const gap = 6;
/** Between the menu's edge and its rows. */
export const dropdownPad = 6;
const pad = dropdownPad;
const maxText = 2;
/** Beyond this, a row's detail moves under its label. */
const besideText = 1.3;
const buttonHeight = 58;

const sizes = {
  finger: { row: dropdownRow, text: 16, detail: 13, icon: 18, line: 20, inset: 8, tile: 30 },
  pointer: { row: 32, text: 14, detail: 12, icon: 16, line: 18, inset: 6, tile: 24 },
} as const;
type DropdownSize = (typeof sizes)[keyof typeof sizes];
/** A wide browser or Mac window has a pointer, so its rows can sit closer. */
export function useDropdownSize(): DropdownSize {
  const { width } = useWindowDimensions();
  return Platform.OS === "web" && width >= 768 ? sizes.pointer : sizes.finger;
}

/**
 * Below the trigger, or above it when only there it has room; lined up with its nearer side, or
 * with the `end` a row keeps its value at.
 */
export function dropdownPlace(
  anchor: Anchor,
  tall: number,
  /** The widest the menu gets. */
  wide: number,
  window: { width: number; height: number },
  insets: { top: number; bottom: number; left: number; right: number },
  end = false,
) {
  const top = insets.top + edge;
  const bottom = window.height - insets.bottom - edge;
  const under = Math.max(top, anchor.y + anchor.height + gap);
  const over = Math.min(bottom, anchor.y - gap);
  const below = bottom - under;
  const above = over - top;
  const up = tall > below && above > below;
  const right = end || anchor.x + anchor.width / 2 >= window.width / 2;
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

/** Room for a name and one short line beside it. */
export const dropdownDetailWidth = 304;
/** Side by side needs whole words, so larger text turns buttons back into rows. */
export const inButtons = (group: DropdownGroup, fontScale: number) =>
  !!group.buttons && fontScale <= besideText;
/** Every row keeps the icon column when any of them has one, so the words line up. */
export const hasPictures = (groups: readonly DropdownGroup[]) =>
  groups.some(({ items }) => items.some(pictureOf));
const pictureOf = (item: DropdownItem) => item.icon || item.leading;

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
          boxShadow: `0px 1px 2px rgba(0,0,0,0.06), 0px 14px 40px rgba(0,0,0,${t.dark ? 0.5 : 0.17})`,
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
  end,
  onClose,
  onClosed,
}: {
  anchor: Anchor | null;
  label: string;
  groups: readonly DropdownGroup[];
  end?: boolean | undefined;
  onClose: () => void;
  /** The menu has left the screen, before a picked action runs. */
  onClosed?: () => void;
}) {
  const window = useWindowDimensions();
  const insets = useSafeAreaInsets();
  const size = useDropdownSize();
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
      (sum, group) =>
        sum +
        (group.title ? 26 * scale : 0) +
        (inButtons(group, scale)
          ? buttonHeight
          : group.items.reduce((rows, item) => {
              const under = item.detail && scale > besideText ? size.line * scale : 0;
              const text = Math.max(size.line * scale + under, item.tile ? size.tile : 0);
              return rows + Math.max(size.row, text + size.inset * 2);
            }, 0)) +
        pad * 2,
      0,
    );
  const detailed = visible.some(({ items }) => items.some((item) => item.detail));
  const buttons = Math.max(
    0,
    ...visible.map((group) => (inButtons(group, scale) ? group.items.length : 0)),
  );
  const wide = Math.min(
    window.width - insets.left - insets.right - edge * 2,
    (detailed ? dropdownDetailWidth : 300) * Math.min(scale, 1.3),
  );
  const place = last && dropdownPlace(last, tall, wide, window, insets, end);
  const firstId = visible.flatMap(({ items }) => items).find((item) => !item.disabled)?.id;
  const pick = (item: DropdownItem) => (item.stays ? item.onPress() : close(item.onPress));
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
                minWidth: Math.min(Math.max(detailed ? 230 : 160, buttons * 70), wide),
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
                contentContainerStyle={{ padding: pad }}
              >
                {visible.map((group, index) => (
                  <Fragment key={group.id}>
                    {index > 0 && <DropdownLine />}
                    <GroupTitle title={group.title} />
                    {inButtons(group, scale) ? (
                      <DropdownButtons>
                        {group.items.map((item) => (
                          <Row
                            key={item.id}
                            item={item}
                            button
                            rowRef={item.id === firstId ? first : undefined}
                            onPress={() => pick(item)}
                          />
                        ))}
                      </DropdownButtons>
                    ) : (
                      group.items.map((item) => (
                        <Row
                          key={item.id}
                          item={item}
                          pictured={hasPictures([group])}
                          rowRef={item.id === firstId ? first : undefined}
                          onPress={() => pick(item)}
                          // A long list opens at the value that is set.
                          onPlace={(y) => {
                            if (item.selected && y + size.row > place.maxHeight)
                              scroll.current?.scrollTo({ y: y - size.row * 2, animated: false });
                          }}
                        />
                      ))
                    )}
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

const rowSide = 10;

/** The hairline between two groups. */
export function DropdownLine() {
  const t = useTheme();
  return (
    <View
      style={{
        height: StyleSheet.hairlineWidth,
        backgroundColor: t.line,
        marginVertical: 4,
        marginHorizontal: rowSide,
      }}
    />
  );
}

function GroupTitle({ title }: { title: string | undefined }) {
  const t = useTheme();
  if (!title) return null;
  return (
    <Text
      accessibilityRole="header"
      numberOfLines={1}
      maxFontSizeMultiplier={maxText}
      style={{
        color: t.secondary,
        fontSize: 13,
        fontWeight: "500",
        paddingHorizontal: rowSide,
        paddingTop: 6,
        paddingBottom: 2,
      }}
    >
      {title}
    </Text>
  );
}

/** Holds a group's buttons, side by side in equal widths. */
export function DropdownButtons({ children }: PropsWithChildren) {
  return <View style={{ flexDirection: "row", gap: pad }}>{children}</View>;
}

/** One button as it is drawn: the icon over one word. */
export function DropdownButtonFace({ item, lit }: { item: DropdownItem; lit: boolean }) {
  const t = useTheme();
  return (
    <View
      style={{
        height: buttonHeight,
        alignItems: "center",
        justifyContent: "center",
        gap: 5,
        borderRadius: dropdownRadius - pad,
        // Lighter than the menu in dark, a shade darker than it in light.
        backgroundColor: withAlpha(t.ink, lit ? 0.14 : t.dark ? 0.08 : 0.05),
        opacity: item.disabled ? 0.4 : 1,
      }}
    >
      {item.icon && <Icon name={item.icon} size={19} color={t.ink} filled={!!item.here} />}
      <Text
        numberOfLines={1}
        maxFontSizeMultiplier={besideText}
        style={{ color: t.ink, fontSize: 13, fontWeight: "500" }}
      >
        {item.label}
      </Text>
    </View>
  );
}

function RowPicture({ item, color }: { item: DropdownItem; color: string }) {
  const size = useDropdownSize();
  const filled = !!item.here || !!item.selected;
  if (item.tile && item.icon)
    return <ColorTile icon={item.icon} tile={item.tile} size={size.tile} filled={filled} />;
  return (
    <View style={{ width: size.icon + 2, alignItems: "center" }}>
      {item.leading ??
        (item.icon && (
          <Icon
            name={item.icon}
            size={Math.round(size.icon * (item.iconScale ?? 1))}
            filled={filled}
            color={color}
          />
        ))}
    </View>
  );
}

/** One row as it is drawn. Whoever holds it owns the touch. */
export function DropdownRowFace({
  item,
  pictured,
  lit,
}: {
  item: DropdownItem;
  pictured: boolean;
  /** Pressed or pointed at. */
  lit: boolean;
}) {
  const t = useTheme();
  const size = useDropdownSize();
  const { fontScale } = useWindowDimensions();
  const color = item.destructive ? t.destructive : t.ink;
  const beside = fontScale <= besideText;
  const chosen = item.choice === "radio" && !!item.selected;
  return (
    <View
      style={{
        minHeight: size.row,
        flexDirection: "row",
        alignItems: "center",
        gap: rowSide,
        paddingLeft: item.tile ? 8 : rowSide,
        paddingRight: rowSide,
        paddingVertical: size.inset,
        borderRadius: dropdownRadius - pad,
        backgroundColor: item.here
          ? withAlpha(item.here, (t.dark ? 0.26 : 0.13) + (lit ? 0.06 : 0))
          : lit || chosen
            ? t.pressed
            : "transparent",
        opacity: item.disabled ? 0.4 : 1,
      }}
    >
      {pictured && <RowPicture item={item} color={color} />}
      <View
        style={{
          flexGrow: 1,
          flexShrink: 1,
          minWidth: 0,
          ...(item.detail && beside && { flexDirection: "row", alignItems: "center", gap: 14 }),
        }}
      >
        <Text
          maxFontSizeMultiplier={maxText}
          style={{
            flexShrink: item.detail && beside ? 0 : 1,
            color,
            fontSize: size.text,
            fontWeight: item.tile || chosen ? "600" : "500",
          }}
        >
          {item.label}
        </Text>
        {!!item.detail && (
          <Text
            numberOfLines={1}
            // Both ends matter: what it is, and when or how much.
            ellipsizeMode="middle"
            maxFontSizeMultiplier={maxText}
            style={{
              color: item.here ? t.ink : t.secondary,
              fontSize: size.detail,
              ...(beside && { flex: 1, minWidth: 0, textAlign: "right" }),
            }}
          >
            {item.detail}
          </Text>
        )}
      </View>
      {item.choice && (
        <View style={{ width: size.icon }}>
          {item.selected && <Icon name="save" size={size.icon} color={t.ink} />}
        </View>
      )}
    </View>
  );
}

function Row({
  item,
  pictured = false,
  button = false,
  rowRef,
  onPress,
  onPlace,
}: {
  item: DropdownItem;
  pictured?: boolean;
  /** Drawn as one of a row of buttons. */
  button?: boolean;
  rowRef: React.Ref<ComponentRef<typeof Pressable>> | undefined;
  onPress: () => void;
  onPlace?: (y: number) => void;
}) {
  return (
    <Pressable
      {...(rowRef && { ref: rowRef })}
      accessibilityRole={item.choice ?? "button"}
      accessibilityLabel={item.spoken ?? [item.label, item.detail].filter(Boolean).join(", ")}
      accessibilityState={{
        disabled: !!item.disabled,
        ...(item.choice && { checked: !!item.selected }),
        ...(item.here && { selected: true }),
      }}
      disabled={!!item.disabled}
      onPress={onPress}
      onLayout={(event) => onPlace?.(event.nativeEvent.layout.y)}
      style={button && { flex: 1 }}
    >
      {(state) => {
        // Browsers also say when a pointer rests on the row.
        const lit = state.pressed || !!(state as { hovered?: boolean }).hovered;
        return button ? (
          <DropdownButtonFace item={item} lit={lit || !!item.here} />
        ) : (
          <DropdownRowFace item={item} pictured={pictured} lit={lit} />
        );
      }}
    </Pressable>
  );
}

/** Where a control is in the window, for a menu it opens. `event` is the touch that asked. */
export function controlAnchor(
  control: Measured | null,
  event: PressEvent | undefined,
  open: (anchor: Anchor) => void,
) {
  const offset = sheetOffset(event);
  // Without a place of its own, the menu still opens, where the finger is.
  if (!control?.measureInWindow) return open(touchAnchor(event));
  control.measureInWindow((x, y, width, height) =>
    open({ x: x + offset.x, y: y + offset.y, width, height }),
  );
}
type Measured = Pick<ComponentRef<typeof View>, "measureInWindow">;

/** A control that opens a menu beside itself. `children` draws it. */
export function Dropdown({
  label,
  menuLabel = label,
  hint,
  disabled = false,
  groups,
  end,
  onOpen,
  onClosed,
  style,
  children,
}: PropsWithChildren<{
  /** What VoiceOver calls the control, with its value when it has one. */
  label: string;
  menuLabel?: string;
  hint?: string;
  disabled?: boolean;
  groups: readonly DropdownGroup[];
  /** The control is a row with its value at the end, so the menu opens there. */
  end?: boolean;
  onOpen?: () => void;
  onClosed?: () => void;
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
          onOpen?.();
          controlAnchor(trigger.current, event, (at) => {
            setUsed(true);
            setAnchor(at);
          });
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
          end={end}
          onClose={() => setAnchor(null)}
          onClosed={() => {
            onClosed?.();
            if (Platform.OS !== "web" && trigger.current)
              AccessibilityInfo.sendAccessibilityEvent?.(trigger.current, "focus");
          }}
        />
      )}
    </>
  );
}
