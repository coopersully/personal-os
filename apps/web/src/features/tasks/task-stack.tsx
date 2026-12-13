import { AnimatePresence, usePresence } from "motion/react";
import { type ReactNode, useLayoutEffect, useRef } from "react";
import { ItemGroup } from "@/components/ui/item";
import type { WorkspaceAction } from "./workspace-actions";

export function TaskStack({
  children,
  label,
  className,
}: {
  children: ReactNode;
  label?: string;
  className?: string;
}) {
  return (
    <ItemGroup aria-label={label} className={`task-stack ${className ?? ""}`}>
      <AnimatePresence initial={false}>{children}</AnimatePresence>
    </ItemGroup>
  );
}

// Only play an exit when the query actually drops the row. A rejected write
// leaves it in the list, with its original focus and retry controls.
export function TaskStackItem({
  children,
  action,
}: {
  children: ReactNode;
  action?: WorkspaceAction | undefined;
}) {
  const row = useRef<HTMLDivElement>(null);
  const [present, remove] = usePresence();
  useLayoutEffect(() => {
    const el = row.current;
    if (present || !remove) return;
    if (
      !action ||
      !el?.animate ||
      window.matchMedia?.("(prefers-reduced-motion: reduce)").matches
    ) {
      remove();
      return;
    }
    const height = `${el.offsetHeight}px`;
    const trash = action === "trash";
    const reverse = action === "restore" || action === "reopen";
    const animation = el.animate(
      [
        { height, clipPath: "inset(0 0 0 0)" },
        {
          height,
          background: trash ? "var(--destructive)" : "var(--selection)",
          clipPath: reverse ? "inset(0 100% 0 0)" : "inset(0 0 0 100%)",
          offset: 0.64,
        },
        { height: "0px", opacity: 0, clipPath: "inset(0 0 0 100%)" },
      ],
      { duration: trash ? 300 : 360, easing: "ease-in-out", fill: "forwards" },
    );
    animation.onfinish = remove;
    return () => animation.cancel();
  }, [present, remove, action]);
  return (
    <div className="task-stack-item" ref={row} inert={!present} aria-hidden={!present}>
      {children}
    </div>
  );
}
