import { useEffect, useRef, useState } from "react";
import { useTheme } from "../../theme";

function ScreenFrame({ path, title, scale }: { path: string; title: string; scale: number }) {
  const container = useRef<HTMLElement>(null);
  const [visible, setVisible] = useState(false);
  const [pinned, setPinned] = useState(false);
  const [revision, setRevision] = useState(0);
  useEffect(() => {
    const element = container.current;
    if (!element) return;
    const observer = new IntersectionObserver(
      ([entry]) => setVisible(entry?.isIntersecting ?? false),
      { rootMargin: "200px" },
    );
    observer.observe(element);
    return () => observer.disconnect();
  }, []);
  const buttonStyle = {
    border: "1px solid #8886",
    borderRadius: 6,
    color: "inherit",
    background: "transparent",
    padding: "4px 8px",
    cursor: "pointer",
  };
  return (
    <section ref={container} style={{ width: 390 * scale, minHeight: 844 * scale + 70 }}>
      <a
        href={path}
        style={{ color: "inherit", display: "block", marginBottom: 8, fontWeight: 600 }}
      >
        {title}
      </a>
      <div style={{ display: "flex", gap: 8, marginBottom: 8 }}>
        <button
          type="button"
          aria-label={`${pinned ? "Unpin" : "Pin"} ${title}`}
          aria-pressed={pinned}
          onClick={() => setPinned(!pinned)}
          style={buttonStyle}
        >
          {pinned ? "Pinned" : "Pin"}
        </button>
        <button
          type="button"
          aria-label={`Reset ${title}`}
          onClick={() => setRevision(revision + 1)}
          style={buttonStyle}
        >
          Reset
        </button>
      </div>
      <div style={{ width: 390 * scale, height: 844 * scale }}>
        {visible || pinned ? (
          <iframe
            key={revision}
            title={title}
            src={path}
            style={{
              display: "block",
              width: 390,
              height: 844,
              transform: `scale(${scale})`,
              transformOrigin: "top left",
              border: "1px solid #8886",
              borderRadius: 20,
              background: "#f8f7f5",
            }}
          />
        ) : (
          <section
            aria-label={`${title} preview loads when visible`}
            style={{ width: "100%", height: "100%", border: "1px solid #8886", borderRadius: 20 }}
          />
        )}
      </div>
    </section>
  );
}

export function PrototypeGallery({ entries, scale = 1 }: { entries: string[][]; scale?: number }) {
  const theme = useTheme();
  return (
    <div
      style={{
        color: theme.ink,
        fontFamily: '-apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif',
        display: "grid",
        gridTemplateColumns: `repeat(auto-fill, ${390 * scale}px)`,
        gap: 24,
      }}
    >
      {entries.map(([path = "", title = ""]) => (
        <ScreenFrame key={path} path={path} title={title} scale={scale} />
      ))}
    </div>
  );
}
