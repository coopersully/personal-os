import { useEffect, useRef, useState } from "react";
import type { GroupImperativeHandle } from "react-resizable-panels";
import { hasGlass } from "@/features/desktop/glass";
import {
  useSaveWorkspacePreferences,
  useWorkspacePreferences,
} from "../workspace-settings/preferences";

export function useMailLayoutPreferences() {
  const settings = useWorkspacePreferences("mail");
  const save = useSaveWorkspacePreferences("mail");
  return { settings, save };
}

// The panel group clamps its percentages to the 280px list and 360px reader
// minima even while CSS shows just one pane. Reapply the saved proportions
// when the workspace grows again. setLayout is a non-user resize, so the
// existing persistence guard won't write the temporary split back.
export function useMacMailSplit(
  split: boolean,
  layout: { "mail-list": number; "mail-reader": number },
) {
  const groupRef = useRef<GroupImperativeHandle>(null);
  const [element, elementRef] = useState<HTMLDivElement | null>(null);
  const enabled = split && hasGlass();
  useEffect(() => {
    if (!enabled || !element) return;
    let frame = 0;
    let lastWidth = 0;
    const observer = new ResizeObserver(([entry]) => {
      const width = entry?.contentRect.width ?? 0;
      if (width === lastWidth) return;
      const growing = width > lastWidth;
      lastWidth = width;
      cancelAnimationFrame(frame);
      if (growing && width >= 641) {
        frame = requestAnimationFrame(() => {
          const group = groupRef.current;
          if (group && group.getLayout()["mail-list"] !== layout["mail-list"])
            group.setLayout(layout);
        });
      }
    });
    observer.observe(element);
    return () => {
      observer.disconnect();
      cancelAnimationFrame(frame);
    };
  }, [element, enabled, layout]);
  return enabled ? { groupRef, elementRef } : {};
}
