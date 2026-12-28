import { type PropsWithChildren, useEffect, useState } from "react";
import { createPortal } from "react-dom";

/** A browser stacks sheets over the whole page, so notices get a layer of their own above them. */
export function NoticeLayer({ children }: PropsWithChildren) {
  const [layer, setLayer] = useState<HTMLElement | null>(null);
  useEffect(() => {
    const element = document.createElement("div");
    // React Native Web's sheets are at 9999.
    element.style.cssText = "position:relative;z-index:10000";
    document.body.append(element);
    setLayer(element);
    return () => element.remove();
  }, []);
  return layer && createPortal(children, layer);
}
