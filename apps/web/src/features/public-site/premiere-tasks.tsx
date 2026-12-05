import { useEffect, useRef } from "react";

/** Keep phone layout in logical mobile pixels as the surrounding device artwork scales. */
export function PremiereTasks() {
  const frame = useRef<HTMLIFrameElement>(null);
  useEffect(() => {
    const screen = frame.current;
    const bezel = screen?.parentElement;
    if (!screen || !bezel) return;
    const resize = () => {
      const scale = bezel.clientWidth / 375;
      if (!scale) return;
      screen.style.height = `${bezel.clientHeight / scale}px`;
      screen.style.transform = `scale(${scale})`;
    };
    resize();
    if (typeof ResizeObserver === "undefined") return;
    const observer = new ResizeObserver(resize);
    observer.observe(bezel);
    return () => observer.disconnect();
  }, []);
  return (
    <iframe
      ref={frame}
      title="Premiere night task workspace"
      src="/previews/tasks/index.html"
      loading="lazy"
      className="absolute inset-0 block h-full w-[375px] max-w-none origin-top-left border-0"
    />
  );
}
