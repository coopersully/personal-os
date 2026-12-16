import type { KeyboardEvent as ReactKeyboardEvent } from "react";
export function SidebarCollapseHandle({
  onResize,
  collapsedWidth = 48,
  expandedWidth = 256,
  minimumOpenWidth = collapsedWidth,
  label = "Collapse or show sidebar",
  reversed = false,
  controls = "app-sidebar",
  className = "",
  width,
}: {
  onResize: (width: number, persist: boolean) => void;
  width: number;
  collapsedWidth?: number;
  expandedWidth?: number;
  minimumOpenWidth?: number;
  label?: string;
  reversed?: boolean;
  controls?: string;
  className?: string;
}) {
  const resizeFromKeyboard = (event: ReactKeyboardEvent<HTMLDivElement>) => {
    if (reversed && (event.key === "ArrowLeft" || event.key === "ArrowRight")) {
      event.preventDefault();
      const shrink = event.key === "ArrowRight";
      const next = width + (shrink ? -24 : 24);
      onResize(
        shrink && width <= minimumOpenWidth
          ? collapsedWidth
          : Math.max(minimumOpenWidth, Math.min(expandedWidth, next)),
        true,
      );
      return;
    }
    const next =
      event.key === "Home" || event.key === "ArrowLeft"
        ? collapsedWidth
        : event.key === "End" || event.key === "ArrowRight"
          ? expandedWidth
          : event.key === "Enter" || event.key === " "
            ? width === collapsedWidth
              ? expandedWidth
              : collapsedWidth
            : null;
    if (next === null) return;
    event.preventDefault();
    onResize(next, true);
  };

  return (
    <hr
      aria-label={label}
      aria-controls={controls}
      aria-valuetext={
        reversed ? `${width} pixels` : width === collapsedWidth ? "Collapsed" : "Expanded"
      }
      aria-orientation="vertical"
      aria-valuemax={expandedWidth}
      aria-valuemin={collapsedWidth}
      aria-valuenow={width}
      className={`sidebar-collapse-handle ${className}`}
      onDoubleClick={() =>
        onResize(width === collapsedWidth ? expandedWidth : collapsedWidth, true)
      }
      onKeyDown={resizeFromKeyboard}
      onPointerDown={(event) => {
        event.preventDefault();
        const handle = event.currentTarget;
        const pointerId = event.pointerId;
        const startX = event.clientX;
        const startWidth = width;
        let finalWidth = width;
        let finished = false;
        const move = (moveEvent: PointerEvent) => {
          finalWidth = Math.min(
            expandedWidth,
            Math.max(
              collapsedWidth,
              startWidth + (reversed ? -1 : 1) * (moveEvent.clientX - startX),
            ),
          );
          onResize(finalWidth, false);
        };
        const finish = () => {
          if (finished) return;
          finished = true;
          handle.removeEventListener("pointermove", move);
          handle.removeEventListener("pointerup", finish);
          handle.removeEventListener("pointercancel", finish);
          handle.removeEventListener("lostpointercapture", finish);
          window.removeEventListener("blur", finish);
          if (handle.hasPointerCapture(pointerId)) handle.releasePointerCapture(pointerId);
          onResize(finalWidth, true);
          handle.blur();
        };
        handle.setPointerCapture(pointerId);
        handle.addEventListener("pointermove", move);
        handle.addEventListener("pointerup", finish, { once: true });
        handle.addEventListener("pointercancel", finish, { once: true });
        handle.addEventListener("lostpointercapture", finish, { once: true });
        window.addEventListener("blur", finish, { once: true });
      }}
      tabIndex={0}
    />
  );
}
