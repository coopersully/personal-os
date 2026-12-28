import { useEffect, useRef, useState } from "react";
import { type ExampleMessage, readExampleMessage } from "./example";

/**
 * Runs an example in a frame of its own. Without `allow-same-origin` it has an origin nobody else
 * has, so it can't reach nohmi's page, its storage or the session.
 */
export function Runner({
  html,
  height,
  onMessage,
}: {
  html: string;
  height: number;
  onMessage: (message: ExampleMessage) => void;
}) {
  const frame = useRef<HTMLIFrameElement>(null);
  const latest = useRef(onMessage);
  latest.current = onMessage;
  const loads = useRef(0);
  const [left, setLeft] = useState(false);
  useEffect(() => {
    const listen = (event: MessageEvent) => {
      // The frame's origin is "null" for every page like it, so the window itself is what is checked.
      if (event.source !== frame.current?.contentWindow) return;
      const message = readExampleMessage(event.data);
      if (message) latest.current(message);
    };
    window.addEventListener("message", listen);
    return () => window.removeEventListener("message", listen);
  }, []);
  if (left) return null;
  return (
    <iframe
      ref={frame}
      title="Result"
      sandbox="allow-scripts"
      referrerPolicy="no-referrer"
      srcDoc={html}
      onLoad={() => {
        loads.current += 1;
        // Code that sends its own frame to another address is stopped there.
        if (loads.current < 2) return;
        setLeft(true);
        onMessage({ type: "log", level: "error", text: "The code tried to leave this page." });
      }}
      style={{ display: "block", width: "100%", height, border: 0, background: "#ffffff" }}
    />
  );
}
