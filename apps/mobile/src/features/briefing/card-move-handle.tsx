import { useEffect, useRef } from "react";
import { Platform, Pressable, View } from "react-native";
import { Icon } from "../../components/icons";
import { useTheme } from "../../theme";

export function CardMoveHandle({
  label,
  pinned,
  disabled,
  choose,
  start,
  move,
  drop,
  cancel,
}: {
  label: string;
  pinned: boolean;
  disabled: boolean;
  choose: () => void;
  start: (x: number, y: number) => void;
  move: (x: number, y: number) => void;
  drop: (x: number, y: number) => void;
  cancel: () => void;
}) {
  const t = useTheme();
  const origin = useRef<{ x: number; y: number } | null>(null);
  const dragging = useRef(false);
  const frame = useRef(0);
  const scrollHost = useRef<HTMLElement | null>(null);
  const pointer = useRef({ x: 0, y: 0 });
  useEffect(
    () => () => {
      if (frame.current) cancelAnimationFrame(frame.current);
    },
    [],
  );
  function scrollAtEdge() {
    frame.current = 0;
    const host = scrollHost.current;
    if (!host || !dragging.current) return;
    const { top, bottom } = host.getBoundingClientRect();
    const { x, y } = pointer.current;
    const distance = y < top + 48 ? y - top - 48 : Math.max(0, y - bottom + 48);
    if (!distance) return;
    const before = host.scrollTop;
    host.scrollTop += Math.max(-18, Math.min(18, distance / 3));
    if (before !== host.scrollTop) {
      move(x, y);
      frame.current = requestAnimationFrame(scrollAtEdge);
    }
  }
  function track(x: number, y: number) {
    if (!origin.current) return;
    if (!dragging.current && Math.hypot(x - origin.current.x, y - origin.current.y) > 5) {
      dragging.current = true;
      start(origin.current.x, origin.current.y);
    }
    if (dragging.current) {
      move(x, y);
      pointer.current = { x, y };
      if (scrollHost.current && !frame.current) frame.current = requestAnimationFrame(scrollAtEdge);
    }
  }
  function finish(x: number, y: number) {
    if (!origin.current) return;
    origin.current = null;
    if (dragging.current) drop(x, y);
    else choose();
    dragging.current = false;
  }
  const body = (
    <Icon
      name={pinned ? "pin" : "reorder"}
      filled={pinned}
      color={pinned ? t.ink : t.secondary}
      size={16}
    />
  );
  if (Platform.OS === "web")
    return (
      <button
        type="button"
        disabled={disabled}
        title={label}
        aria-label={label}
        style={{
          width: 28,
          height: 28,
          display: "grid",
          placeItems: "center",
          touchAction: "none",
          cursor: "grab",
          border: 0,
          background: "transparent",
          color: "inherit",
        }}
        onPointerDown={(e) => {
          if (e.button !== 0 || !e.isPrimary) return;
          e.currentTarget.setPointerCapture(e.pointerId);
          let host = e.currentTarget.parentElement;
          while (
            host &&
            !(
              host.scrollHeight > host.clientHeight &&
              /auto|scroll/.test(getComputedStyle(host).overflowY)
            )
          )
            host = host.parentElement;
          scrollHost.current = host ?? (document.scrollingElement as HTMLElement | null);
          origin.current = { x: e.clientX, y: e.clientY };
        }}
        onPointerMove={(e) => track(e.clientX, e.clientY)}
        onPointerUp={(e) => finish(e.clientX, e.clientY)}
        onPointerCancel={() => {
          origin.current = null;
          dragging.current = false;
          cancel();
        }}
        onClick={(e) => {
          if (e.detail === 0) choose();
        }}
        onKeyDown={(e) => {
          if (e.key === "Escape") {
            origin.current = null;
            dragging.current = false;
            cancel();
          }
        }}
      >
        {body}
      </button>
    );
  return (
    <View
      onStartShouldSetResponderCapture={() => !disabled}
      onResponderGrant={(e) => {
        origin.current = { x: e.nativeEvent.pageX, y: e.nativeEvent.pageY };
      }}
      onResponderMove={(e) => track(e.nativeEvent.pageX, e.nativeEvent.pageY)}
      onResponderTerminationRequest={() => !dragging.current}
      onResponderRelease={(e) => finish(e.nativeEvent.pageX, e.nativeEvent.pageY)}
      onResponderTerminate={() => {
        origin.current = null;
        dragging.current = false;
        cancel();
      }}
    >
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={label}
        disabled={disabled}
        onPress={choose}
        style={{ width: 28, height: 28, alignItems: "center", justifyContent: "center" }}
      >
        {body}
      </Pressable>
    </View>
  );
}
