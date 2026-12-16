import { QueryClientContext } from "@tanstack/react-query";
import { AnimatePresence, usePresence } from "motion/react";
import { type ReactNode, useContext, useEffect, useLayoutEffect, useRef } from "react";
import { ItemGroup } from "@/components/ui/item";
import { taskMotion } from "./task-motion";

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

const wipe = 230;
const collapse = 200;
const ease = "cubic-bezier(.2,0,.2,1)";
export function TaskStackItem({
  children,
  recordKey,
  completed = false,
}: {
  children: ReactNode;
  recordKey: string;
  completed?: boolean;
}) {
  const client = useContext(QueryClientContext);
  const row = useRef<HTMLDivElement>(null);
  const previous = useRef<boolean | undefined>(undefined);
  const [present, remove] = usePresence();
  useLayoutEffect(() => {
    const el = row.current;
    const before = previous.current;
    previous.current = completed;
    const action = taskMotion(client, recordKey);
    if (!present || !el?.animate || window.matchMedia?.("(prefers-reduced-motion: reduce)").matches)
      return;
    // A paged list (Today) can add a replacement in the very same render.
    if (
      before === undefined &&
      el.parentElement?.querySelector(":scope > .task-stack-item[data-task-exit]")
    ) {
      const grow = el.animate(
        [
          { height: "0px", opacity: 0, overflow: "clip" },
          { height: `${el.offsetHeight}px`, opacity: 1, overflow: "clip" },
        ],
        { delay: wipe, duration: collapse, fill: "backwards", easing: ease },
      );
      // Strict Mode can replay the layout effect before the first frame.
      grow.onfinish = () => grow.cancel();
    }
    // A view including completed work keeps the row. Confirm without hiding it.
    if (before === false && completed && action === "complete") {
      el.dataset.glint = "complete";
      const clear = () => {
        delete el.dataset.glint;
      };
      const timeout = window.setTimeout(clear, wipe);
      return () => {
        window.clearTimeout(timeout);
        clear();
      };
    }
  }, [client, recordKey, present, completed]);

  // Motion registers exiting keys in the parent layout effect. Even an
  // instant exit must signal removal after that registration.
  useEffect(() => {
    if (present || !remove) return;
    const el = row.current;
    const action = taskMotion(client, recordKey);
    if (
      !el?.animate ||
      !action ||
      window.matchMedia?.("(prefers-reduced-motion: reduce)").matches
    ) {
      remove();
      return;
    }
    const height = `${el.offsetHeight}px`;
    const reverse = action === "restore" || action === "reopen";
    const end = reverse ? "inset(0 100% 0 0)" : "inset(0 0 0 100%)";
    el.dataset.glint = action;
    const animation = el.animate(
      [
        { height, clipPath: "inset(0 0 0 0)" },
        { height, clipPath: end, offset: wipe / (wipe + collapse), easing: ease },
        { height: "0px", clipPath: end },
      ],
      { duration: wipe + collapse, fill: "forwards" },
    );
    animation.onfinish = remove;
    return () => {
      animation.onfinish = null;
      animation.cancel();
      delete el.dataset.glint;
    };
  }, [client, recordKey, present, remove]);
  return (
    <div
      className="task-stack-item"
      ref={row}
      data-task-exit={!present ? taskMotion(client, recordKey) : undefined}
      inert={!present}
      aria-hidden={!present}
    >
      {children}
    </div>
  );
}
