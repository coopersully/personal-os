import { useCallback, useEffect, useRef } from "react";
import { type StoryId, taskLists } from "./landing-stories";

/** Keep phone layout in logical mobile pixels as the surrounding device artwork scales. */
export function PremiereTasks({ id, theme }: { id: StoryId; theme: string }) {
  const frame = useRef<HTMLIFrameElement>(null);
  const syncTheme = useCallback(() => {
    const root = frame.current?.contentDocument?.documentElement;
    if (root) root.dataset.nohmiTheme = theme;
  }, [theme]);
  useEffect(syncTheme, [syncTheme]);
  useEffect(() => {
    const screen = frame.current;
    const bezel = screen?.parentElement;
    if (!screen || !bezel) return;
    const resize = () => {
      const logicalWidth = Math.max(320, bezel.clientWidth);
      const scale = bezel.clientWidth / logicalWidth;
      if (!scale) return;
      screen.style.width = `${logicalWidth}px`;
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
      onLoad={syncTheme}
      title={taskLists[id].title + " task workspace"}
      src={`/previews/tasks/index.html?story=${id}`}
      loading="lazy"
      className="absolute inset-0 block h-full w-[375px] max-w-none origin-top-left border-0"
    />
  );
}
