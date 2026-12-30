import { useLayoutEffect, useRef, useState } from "react";

/** Keep the time intact or omit it. CSS truncation can change which hour a person reads. */
export function laneLabel(
  height: number,
  width: number,
  range: string,
  start: string,
  measure: (text: string) => number,
) {
  const lines = Math.max(1, Math.floor((height - 4) / 16));
  const time =
    lines < 2
      ? null
      : ([range, start].find((candidate) => candidate && measure(candidate) <= width) ?? null);
  return { time, titleLines: lines - (time ? 1 : 0) };
}

export function LaneLabel({
  height,
  width,
  title,
  range,
  start,
  color,
}: {
  height: number;
  width: number;
  title: string;
  range: string;
  start: string;
  color: string;
}) {
  const label = useRef<HTMLSpanElement>(null);
  const [budget, setBudget] = useState(() =>
    laneLabel(height, width, range, start, (text) => text.length * 8),
  );
  useLayoutEffect(() => {
    const el = label.current;
    if (!el || typeof CanvasRenderingContext2D === "undefined") return;
    const context = document.createElement("canvas").getContext("2d");
    if (!context) return;
    const style = getComputedStyle(el);
    context.font = style.font || `${style.fontSize} ${style.fontFamily}`;
    setBudget(
      laneLabel(height, width, range, start, (text) => Math.ceil(context.measureText(text).width)),
    );
  }, [height, width, range, start]);
  return (
    <span ref={label} style={{ display: "block", maxWidth: width }}>
      <strong
        style={{
          display: "-webkit-box",
          WebkitBoxOrient: "vertical",
          WebkitLineClamp: budget.titleLines,
          overflow: "hidden",
          fontWeight: 600,
        }}
      >
        {title}
      </strong>
      {budget.time && (
        <span style={{ display: "block", whiteSpace: "nowrap", color }}>{budget.time}</span>
      )}
    </span>
  );
}
