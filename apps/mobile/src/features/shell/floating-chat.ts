import { useRef, useState } from "react";
import type { ViewStyle } from "react-native";

/** The Mac shell's keys, so a floating chat keeps its corner and size across both hosts. */
export const floatingChatKey = "agent-chat-floating";
export const floatingLayoutKey = "agent-chat-floating-layout";

const defaults = { right: true, bottom: true, width: 344, height: 420 };
type Layout = typeof defaults;
const clamp = (value: number, min: number, max: number) => Math.min(max, Math.max(min, value));
const margin = 16;

function readLayout(): Layout {
  try {
    const saved = JSON.parse(globalThis.localStorage.getItem(floatingLayoutKey) ?? "null");
    if (
      typeof saved?.right === "boolean" &&
      typeof saved.bottom === "boolean" &&
      Number.isFinite(saved.width) &&
      Number.isFinite(saved.height)
    )
      return {
        right: saved.right,
        bottom: saved.bottom,
        width: clamp(saved.width, 288, 640),
        height: clamp(saved.height, 280, 840),
      };
  } catch {
    // Blocked or invalid preferences use the default corner.
  }
  return defaults;
}

type Pointer = {
  button: number;
  isPrimary?: boolean;
  pointerId: number;
  clientX: number;
  clientY: number;
};
type Gesture = { kind: "move" | "resize"; id: number; x: number; y: number };
type Offset = { x: number; y: number };

// React Native Web forwards DOM pointer and key events; these are their shapes.
type PointerHandler = (event: { nativeEvent: Pointer; currentTarget: unknown }) => void;
type KeyHandler = (event: { key: string; preventDefault: () => void }) => void;

/**
 * The floating chat's corner and size. Dragging the title snaps the pane to the nearest corner of
 * the window; dragging the grip resizes it. Arrow keys do both without a pointer.
 */
export function useFloatingChat(area: { width: number; height: number; leading: number }) {
  const [layout, setLayout] = useState(readLayout);
  const [offset, setOffset] = useState<Offset | null>(null);
  const gesture = useRef<Gesture | null>(null);
  const { right, bottom } = layout;
  const commit = (next: Layout) => {
    setLayout(next);
    try {
      globalThis.localStorage.setItem(floatingLayoutKey, JSON.stringify(next));
    } catch {
      // In-memory positioning still works.
    }
  };
  // The pane never grows past the window, previews included.
  const maxWidth = Math.min(640, Math.max(288, area.width - area.leading - 2 * margin));
  const maxHeight = Math.min(840, Math.max(280, area.height - 2 * margin));
  const width = clamp(layout.width, 288, maxWidth);
  const height = clamp(layout.height, 280, maxHeight);
  const resized = (x: number, y: number): Layout => ({
    ...layout,
    width: clamp(width + (right ? -x : x), 288, maxWidth),
    height: clamp(height + (bottom ? -y : y), 280, maxHeight),
  });
  const handle = (kind: Gesture["kind"]) => {
    const onPointerDown: PointerHandler = ({ nativeEvent: e, currentTarget }) => {
      if (gesture.current || e.button !== 0 || e.isPrimary === false) return;
      (currentTarget as { setPointerCapture?: (id: number) => void }).setPointerCapture?.(
        e.pointerId,
      );
      gesture.current = { kind, id: e.pointerId, x: e.clientX, y: e.clientY };
    };
    const onPointerMove: PointerHandler = ({ nativeEvent: e }) => {
      const start = gesture.current;
      if (start?.id === e.pointerId) setOffset({ x: e.clientX - start.x, y: e.clientY - start.y });
    };
    const finish =
      (cancelled: boolean): PointerHandler =>
      ({ nativeEvent: e }) => {
        const start = gesture.current;
        if (start?.id !== e.pointerId) return;
        gesture.current = null;
        setOffset(null);
        const x = e.clientX - start.x;
        const y = e.clientY - start.y;
        if (cancelled || Math.abs(x) + Math.abs(y) < 3) return;
        if (kind === "resize") return commit(resized(x, y));
        // Snap to whichever corner the pane's centre was dropped nearest.
        const left = right ? area.width - margin - width : area.leading + margin;
        const top = bottom ? area.height - margin - height : margin;
        commit({
          ...layout,
          right: left + width / 2 + x >= (area.leading + area.width) / 2,
          bottom: top + height / 2 + y >= area.height / 2,
        });
      };
    const onKeyDown: KeyHandler = (e) => {
      const x = e.key === "ArrowLeft" ? -1 : e.key === "ArrowRight" ? 1 : 0;
      const y = e.key === "ArrowUp" ? -1 : e.key === "ArrowDown" ? 1 : 0;
      if (!x && !y) return;
      e.preventDefault();
      commit(
        kind === "move"
          ? { ...layout, right: x ? x > 0 : right, bottom: y ? y > 0 : bottom }
          : resized(24 * x, 24 * y),
      );
    };
    return {
      onPointerDown,
      onPointerMove,
      onPointerUp: finish(false),
      onPointerCancel: finish(true),
      onKeyDown,
    };
  };
  const moving = offset && gesture.current?.kind === "move" ? offset : null;
  const sizing = offset && gesture.current?.kind === "resize" ? resized(offset.x, offset.y) : null;
  const style: ViewStyle = {
    position: "absolute",
    width: sizing?.width ?? width,
    height: sizing?.height ?? height,
    ...(right ? { right: margin } : { left: area.leading + margin }),
    ...(bottom ? { bottom: margin } : { top: margin }),
    ...(moving ? { transform: [{ translateX: moving.x }, { translateY: moving.y }] } : {}),
  };
  return {
    corner: `${bottom ? "bottom" : "top"}-${right ? "right" : "left"}` as const,
    style,
    move: handle("move"),
    resize: handle("resize"),
  };
}

export type FloatingHandle = ReturnType<typeof useFloatingChat>["move"];
