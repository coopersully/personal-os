import { type ReactNode, useState } from "react";
import {
  Platform,
  Pressable,
  type StyleProp,
  StyleSheet,
  View,
  type ViewStyle,
} from "react-native";
import { GestureDetector, usePanGesture } from "react-native-gesture-handler";
import { useTheme } from "../../theme";
import { Icon } from "../icons";
import { separatorWidth } from "../separator";
import { formRow } from "./form-rows";

const phone = Platform.OS !== "web";
const rowHeight = phone ? 64 : 60;

/** Where a row dragged by `offset` points would land. */
export function dropIndex(from: number, offset: number, count: number) {
  return Math.min(count - 1, Math.max(0, from + Math.round(offset / rowHeight)));
}

/** Rows of a form group the person puts in order by holding one and dragging it. A tap opens one. */
export function ReorderList<T extends { id: string }>({
  items,
  label,
  onOpen,
  onMove,
  children,
  disabled = false,
}: {
  items: readonly T[];
  /** What a screen reader calls the row. */
  label: (item: T, index: number) => string;
  onOpen: (item: T) => void;
  onMove: (from: number, to: number) => void;
  children: (item: T, index: number) => ReactNode;
  disabled?: boolean;
}) {
  const [drag, setDrag] = useState<{ from: number; offset: number } | null>(null);
  const target = drag && dropIndex(drag.from, drag.offset, items.length);
  return (
    <View>
      {items.map((item, index) => {
        // The rows between the start and the landing place step aside to show the gap.
        const aside =
          drag === null || target === null || index === drag.from
            ? 0
            : index > drag.from && index <= target
              ? -rowHeight
              : index < drag.from && index >= target
                ? rowHeight
                : 0;
        return (
          <Row
            key={item.id}
            label={label(item, index)}
            disabled={disabled}
            offset={drag?.from === index ? drag.offset : aside}
            lifted={drag?.from === index}
            first={index === 0}
            last={index === items.length - 1}
            onOpen={() => onOpen(item)}
            onDrag={(offset) => setDrag({ from: index, offset })}
            onDrop={(offset) => {
              setDrag(null);
              const to = offset === null ? index : dropIndex(index, offset, items.length);
              if (to !== index) onMove(index, to);
            }}
            onStep={(by) => onMove(index, index + by)}
          >
            {children(item, index)}
          </Row>
        );
      })}
    </View>
  );
}

function Row({
  label,
  disabled,
  offset,
  lifted,
  first,
  last,
  onOpen,
  onDrag,
  onDrop,
  onStep,
  children,
}: {
  label: string;
  disabled: boolean;
  offset: number;
  lifted: boolean;
  first: boolean;
  last: boolean;
  onOpen: () => void;
  onDrag: (offset: number) => void;
  /** Null when the drag was interrupted, so nothing moves. */
  onDrop: (offset: number | null) => void;
  onStep: (by: -1 | 1) => void;
  children: ReactNode;
}) {
  const t = useTheme();
  // A short hold separates a drag from a scroll that starts on the same row.
  const pan = usePanGesture({
    enabled: !disabled,
    activateAfterLongPress: 180,
    runOnJS: true,
    disableReanimated: true,
    onActivate: () => onDrag(0),
    onUpdate: (event) => onDrag(event.translationY),
    onDeactivate: (event) => onDrop(event.canceled ? null : event.translationY),
  });
  const style: StyleProp<ViewStyle> = {
    backgroundColor: t.surface,
    transform: [{ translateY: offset }],
    ...(lifted
      ? { zIndex: 1, boxShadow: "0 6px 18px rgba(0, 0, 0, 0.18)", borderRadius: 14 }
      : null),
  };
  return (
    <GestureDetector gesture={pan}>
      <View collapsable={false} style={style}>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={label}
          accessibilityHint="Opens it. Hold and drag to reorder."
          accessibilityState={{ disabled }}
          accessibilityActions={[
            ...(first ? [] : [{ name: "up", label: "Move up" }]),
            ...(last ? [] : [{ name: "down", label: "Move down" }]),
          ]}
          onAccessibilityAction={({ nativeEvent }) => {
            if (!disabled) onStep(nativeEvent.actionName === "up" ? -1 : 1);
          }}
          disabled={disabled}
          onPress={onOpen}
          style={({ pressed }) => [
            formRow,
            !first && {
              borderTopWidth: separatorWidth(StyleSheet.hairlineWidth),
              borderColor: t.line,
            },
            { height: rowHeight, opacity: disabled ? 0.4 : pressed ? 0.6 : 1 },
          ]}
        >
          <View style={{ flex: 1, minWidth: 0 }}>{children}</View>
          {phone ? (
            <View style={{ width: 20, alignItems: "center", gap: 4 }}>
              {[0, 1].map((line) => (
                <View
                  key={line}
                  style={{ width: 14, height: 1.5, borderRadius: 1, backgroundColor: t.secondary }}
                />
              ))}
            </View>
          ) : (
            <Icon name="reorder" size={20} color={t.secondary} />
          )}
        </Pressable>
      </View>
    </GestureDetector>
  );
}
