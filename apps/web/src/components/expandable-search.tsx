import { type ReactNode, useEffect, useId, useLayoutEffect, useRef, useState } from "react";
import { ActionButton as Button } from "@/components/action-button";
import { useDesktopFilters } from "./data-view-controls";
import { SearchIcon, XIcon } from "./icons";

/** Keep the real input mounted, including its URL state, composition and popup anchor. */
export function ExpandableSearch({
  compact = false,
  label,
  children,
  value,
  onClear,
  onOpen,
  onClose,
}: {
  compact?: boolean;
  label: string;
  children: ReactNode;
  value: string;
  onClear: () => void;
  onOpen?: () => void;
  onClose?: () => void;
}) {
  const desktop = useDesktopFilters() && !compact;
  const [expanded, setExpanded] = useState(!!value);
  const host = useRef<HTMLElement>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  const focus = useRef(false);
  const id = useId();
  useEffect(() => {
    if (value) setExpanded(true);
  }, [value]);
  useLayoutEffect(() => {
    if (!focus.current) return;
    focus.current = false;
    const target = expanded
      ? host.current?.querySelector<HTMLInputElement>(
          "input:not([type=hidden], [aria-hidden=true])",
        )
      : trigger.current;
    target?.focus();
  }, [expanded]);
  function show() {
    if (expanded)
      host.current
        ?.querySelector<HTMLInputElement>("input:not([type=hidden], [aria-hidden=true])")
        ?.select();
    else {
      focus.current = true;
      setExpanded(true);
    }
    onOpen?.();
  }
  function close() {
    onClose?.();
    onClear();
    focus.current = true;
    setExpanded(false);
  }
  useEffect(() => {
    if (!desktop) return;
    const shortcut = (event: KeyboardEvent) => {
      if (
        event.defaultPrevented ||
        event.isComposing ||
        !host.current?.getClientRects().length ||
        document.querySelector('[role="dialog"][data-state="open"]')
      )
        return;
      const slash =
        event.key === "/" &&
        !event.metaKey &&
        !event.altKey &&
        !event.ctrlKey &&
        !(
          event.target instanceof Element &&
          event.target.closest('input,textarea,select,[contenteditable="true"],[role="textbox"]')
        );
      if (!slash && !((event.metaKey || event.ctrlKey) && event.altKey && event.code === "KeyF"))
        return;
      event.preventDefault();
      show();
    };
    window.addEventListener("keydown", shortcut);
    return () => window.removeEventListener("keydown", shortcut);
  });
  if (!desktop) return children;
  return (
    <search
      aria-label={label}
      className="page-finder"
      data-expanded={expanded}
      ref={host}
      onKeyDownCapture={(event) => {
        if (event.key === "Escape" && !event.nativeEvent.isComposing && expanded) {
          event.preventDefault();
          event.stopPropagation();
          close();
        }
      }}
      onBlur={(event) => {
        if (
          event.target !== trigger.current &&
          !value &&
          !event.currentTarget.contains(event.relatedTarget) &&
          !(
            event.relatedTarget instanceof Element &&
            event.relatedTarget.closest('[data-slot="combobox-content"]')
          )
        ) {
          setExpanded(false);
        }
      }}
    >
      <Button
        type="button"
        ref={trigger}
        size="icon"
        variant="ghost"
        aria-expanded={expanded}
        aria-controls={id}
        aria-label={label}
        aria-keyshortcuts="/ Meta+Alt+F Control+Alt+F"
        title={`${label} (/)`}
        onMouseDown={(event) => event.preventDefault()}
        onClick={show}
        tabIndex={expanded ? -1 : 0}
      >
        <SearchIcon aria-hidden />
      </Button>
      <div id={id} className="page-finder__field" inert={!expanded}>
        {children}
        <Button
          type="button"
          variant="ghost"
          size="icon-sm"
          aria-label="Close search"
          onMouseDown={(e) => e.preventDefault()}
          onClick={close}
        >
          <XIcon aria-hidden />
        </Button>
      </div>
    </search>
  );
}
