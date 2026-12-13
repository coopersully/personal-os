import {
  mailDecisionChatEvent,
  mailDecisionChatGlobal,
} from "@personal-os/client-features/navigation";
import {
  Activity,
  type ReactNode,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { createPortal } from "react-dom";
import { PanelLeftIcon, SparklesIcon } from "@/components/icons";
import { SidebarCollapseHandle } from "@/components/sidebar-collapse-handle";
import { Button } from "@/components/ui/button";
import { Sheet, SheetContent, SheetTitle, SheetTrigger } from "@/components/ui/sheet";
import { hasGlass } from "@/features/desktop/glass";
import { LiveConversation } from "@/features/texting/conversation";
import { DemoConversation } from "@/features/texting/demo-conversation";
import { useMediaQuery } from "@/hooks/use-media-query";

function readPanePreference(key: string) {
  try {
    return localStorage.getItem(key);
  } catch {
    return null;
  }
}

function savePanePreference(key: string, value: string) {
  try {
    localStorage.setItem(key, value);
  } catch {
    // Private or restricted browsers can still use the in-memory pane state.
  }
}

// Spatial views need their full width. An explicit choice in Mail should
// neither hide the general conversation in Tasks nor reopen it in Calendar.
function chatPaneScope(workspace?: string) {
  if (workspace === "finances") return "finance";
  if (
    hasGlass() &&
    (workspace === "mail" || workspace === "settings" || workspace === "calendar")
  ) {
    return workspace;
  }
  return "agent";
}

export function AgentChatPane({
  workspace,
  content,
  triggerTarget,
  userId,
  timeZone,
  demo,
}: {
  workspace?: string;
  content?: ReactNode;
  triggerTarget: HTMLElement | null;
  userId: string;
  timeZone: string;
  demo: boolean;
}) {
  const compact = useMediaQuery("(max-width: 900px)");
  const [open, setOpen] = useState(false);
  const scope = chatPaneScope(workspace);
  const preferenceKey = `${scope}-chat-hidden`;
  const saved = useMemo(() => readPanePreference(preferenceKey), [preferenceKey]);
  const [choices, setChoices] = useState<Record<string, boolean>>({});
  const collapsed = choices[scope] ?? (saved === null ? scope !== "agent" : saved === "true");
  const glass = hasGlass();
  const pane = useRef<HTMLElement>(null);
  const opener = useRef<HTMLButtonElement>(null);
  const [suspended, setSuspended] = useState(collapsed);
  const [preview, setPreview] = useState<number | null>(null);
  // Let the closing animation finish before Activity hides the draft and
  // suspends subscriptions. A quick reversal cancels the previous close.
  useLayoutEffect(() => {
    if (!glass || compact) return;
    if (!collapsed) {
      setSuspended(false);
      return;
    }
    const animations = pane.current?.getAnimations?.() ?? [];
    if (!animations.length) {
      setSuspended(true);
      return;
    }
    let cancelled = false;
    void Promise.allSettled(animations.map((animation) => animation.finished)).then(() => {
      if (!cancelled) setSuspended(true);
    });
    return () => {
      cancelled = true;
    };
  }, [glass, collapsed, compact]);
  const [width, setWidth] = useState(() =>
    Math.max(240, Math.min(560, Number(readPanePreference("agent-chat-width")) || 320)),
  );
  useEffect(() => {
    const reveal = () => {
      setChoices((current) => ({ ...current, [scope]: false }));
      setOpen(true);
    };
    window.addEventListener(mailDecisionChatEvent, reveal);
    return () => {
      window.removeEventListener(mailDecisionChatEvent, reveal);
      delete window[mailDecisionChatGlobal];
    };
  }, [scope]);
  const toggle = () => {
    savePanePreference(preferenceKey, String(!collapsed));
    setChoices((current) => ({ ...current, [scope]: !collapsed }));
  };
  const conversation = (
    <div className={`relative isolate flex min-h-0 flex-1 flex-col${content ? "" : " px-4"}`}>
      {content ??
        (demo ? (
          <DemoConversation userId={userId} timeZone={timeZone} embedded />
        ) : (
          <LiveConversation userId={userId} timeZone={timeZone} embedded />
        ))}
    </div>
  );
  const label = compact || collapsed ? "Open agent chat" : "Hide agent chat";
  const trigger = (
    <Button
      ref={opener}
      variant="ghost"
      size="icon"
      aria-label={label}
      title={label}
      {...(!compact && {
        "aria-expanded": !collapsed,
        "aria-controls": collapsed ? undefined : "agent-chat-pane",
        onClick: toggle,
      })}
    >
      <PanelLeftIcon aria-hidden="true" className="rotate-180" />
    </Button>
  );
  if (compact)
    return (
      <Sheet open={open} onOpenChange={setOpen}>
        {triggerTarget &&
          createPortal(<SheetTrigger asChild>{trigger}</SheetTrigger>, triggerTarget)}
        <SheetContent className="gap-0 pt-12" aria-describedby={undefined}>
          <SheetTitle className="sr-only">Agent chat</SheetTitle>
          {conversation}
        </SheetContent>
      </Sheet>
    );
  return (
    <>
      {triggerTarget && createPortal(trigger, triggerTarget)}
      {/* Mac routes can collapse the same conversation when changing workspace.
          Suspend its effects and preserve the draft until the pane is reopened. */}
      {(!collapsed || glass) && (
        <aside
          id="agent-chat-pane"
          ref={pane}
          inert={collapsed}
          aria-hidden={collapsed}
          data-resizing={preview !== null || undefined}
          style={{ width: collapsed ? 0 : `min(${preview ?? width}px, 38vw)` }}
          aria-label="Agent chat"
          className="agent-chat-preview sticky top-0 flex h-dvh min-w-0 flex-col bg-background"
        >
          <SidebarCollapseHandle
            className="agent-chat-resize"
            reversed
            controls="agent-chat-pane"
            label="Resize agent chat"
            collapsedWidth={glass ? 0 : 240}
            minimumOpenWidth={240}
            expandedWidth={560}
            width={preview ?? width}
            onResize={(next, persist) => {
              if (!persist) {
                setPreview(next);
                return;
              }
              setPreview(null);
              if (glass && next < 120) {
                opener.current?.focus({ preventScroll: true });
                toggle();
                return;
              }
              const restored = Math.max(240, next);
              setWidth(restored);
              savePanePreference("agent-chat-width", String(restored));
            }}
          />
          <Activity mode={collapsed && suspended ? "hidden" : "visible"}>
            <div className="agent-chat-body flex min-h-0 flex-1 flex-col">
              <h2 className="agent-chat-toolbar gap-2 text-sm font-semibold">
                <SparklesIcon className="size-4" />
                {workspace === "mail" && hasGlass() ? "Mail chat" : "Agent chat"}
              </h2>
              {conversation}
            </div>
          </Activity>
        </aside>
      )}
    </>
  );
}
