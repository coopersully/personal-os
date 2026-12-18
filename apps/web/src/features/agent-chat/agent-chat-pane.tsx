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
import { ActionTooltip, ActionButton as Button } from "@/components/action-button";
import { AgentAvatar } from "@/components/agent-identity";
import { CommentIcon, DockChatIcon, FloatChatIcon, PanelLeftIcon } from "@/components/icons";
import { SidebarCollapseHandle } from "@/components/sidebar-collapse-handle";
import { Sheet, SheetContent, SheetTitle, SheetTrigger } from "@/components/ui/sheet";
import { hasGlass, onWindowCommand } from "@/features/desktop/glass";
import { LiveConversation } from "@/features/texting/conversation";
import { DemoConversation } from "@/features/texting/demo-conversation";
import { useMediaQuery } from "@/hooks/use-media-query";
import { ChatInfo, ChatInfoSlot } from "./chat-info";
import { ComposerReviews } from "./composer";
import { useFloatingChat } from "./floating-chat";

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

export function AgentChatPane({
  workspace,
  content,
  reviews,
  triggerTarget,
  userId,
  timeZone,
  demo,
}: {
  workspace?: string;
  content?: ReactNode;
  reviews?: ReactNode;
  triggerTarget: HTMLElement | null;
  userId: string;
  timeZone: string;
  demo: boolean;
}) {
  const compact = useMediaQuery("(max-width: 900px)");
  const [open, setOpen] = useState(false);
  const glass = hasGlass();
  const title =
    workspace === "finances" ? "Finances" : workspace === "mail" ? "Mail" : "Coordinator";
  const scope = !glass && workspace === "finances" ? "finance" : "agent";
  const preferenceKey = `${scope}-chat-hidden`;
  const saved = useMemo(() => readPanePreference(preferenceKey), [preferenceKey]);
  const [choices, setChoices] = useState<Record<string, boolean>>({});
  const collapsed = choices[scope] ?? (saved === null ? scope !== "agent" : saved === "true");
  const [detached, setDetached] = useState(
    () => glass && readPanePreference("agent-chat-floating") === "true",
  );
  const floating = glass && !compact && detached;
  const [infoSlot, setInfoSlot] = useState<HTMLDivElement | null>(null);
  const focusToggle = useRef<boolean | null>(null);
  const priorPosition = useRef<DOMRect | undefined>(undefined);
  const pane = useRef<HTMLElement>(null);
  const pip = useFloatingChat(pane);
  const opener = useRef<HTMLButtonElement>(null);
  useLayoutEffect(() => {
    if (focusToggle.current === collapsed) {
      const native = document.documentElement.classList.contains("mac-titlebar");
      const target = native
        ? collapsed
          ? document.getElementById("main-content")
          : pane.current?.querySelector<HTMLElement>(".agent-chat-toolbar button")
        : opener.current;
      target?.focus({ preventScroll: true });
    }
    focusToggle.current = null;
  }, [collapsed]);
  useLayoutEffect(() => {
    const start = priorPosition.current;
    priorPosition.current = undefined;
    const view = pane.current;
    if (!start || !view?.animate || window.matchMedia?.("(prefers-reduced-motion: reduce)").matches)
      return;
    const end = view.getBoundingClientRect();
    if (!end.height || !end.width) return;
    const animation = view.animate(
      [
        {
          transformOrigin: "top left",
          transform: `translate(${start.x - end.x}px,${start.y - end.y}px) scale(${start.width / end.width},${start.height / end.height})`,
          borderRadius: floating ? "0" : "24px",
        },
        { transformOrigin: "top left", transform: "none", borderRadius: floating ? "24px" : "0" },
      ],
      { duration: 250, easing: "cubic-bezier(.2,0,0,1)" },
    );
    return () => animation.cancel();
  }, [floating]);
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
    window.addEventListener("nohmi-reveal-chat", reveal);
    window.addEventListener(mailDecisionChatEvent, reveal);
    return () => {
      window.removeEventListener("nohmi-reveal-chat", reveal);
      window.removeEventListener(mailDecisionChatEvent, reveal);
      delete window[mailDecisionChatGlobal];
    };
  }, [scope]);
  const toggle = () => {
    focusToggle.current = glass ? !collapsed : null;
    savePanePreference(preferenceKey, String(!collapsed));
    setChoices((current) => ({ ...current, [scope]: !collapsed }));
  };
  useEffect(() => {
    if (glass && !compact)
      return onWindowCommand((command) => {
        if (command !== "chat") return false;
        toggle();
        return true;
      });
  });
  const conversation = (
    <div className="chat-pane-content relative isolate flex min-h-0 flex-1 flex-col px-3">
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
      className="chat-panel-toggle"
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
      {collapsed || compact ? (
        <CommentIcon aria-hidden />
      ) : (
        <PanelLeftIcon aria-hidden="true" className="rotate-180" />
      )}
    </Button>
  );
  if (compact)
    return (
      <Sheet open={open} onOpenChange={setOpen}>
        {triggerTarget &&
          createPortal(<SheetTrigger asChild>{trigger}</SheetTrigger>, triggerTarget)}
        <SheetContent className="gap-0 pt-12" aria-describedby={undefined}>
          <SheetTitle className="sr-only">{title}</SheetTitle>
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
          data-floating={floating || undefined}
          data-resizing={preview !== null || undefined}
          data-corner={floating ? pip.corner : undefined}
          style={
            floating ? pip.style : { width: collapsed ? 0 : `min(${preview ?? width}px, 38vw)` }
          }
          aria-label="Agent chat"
          className="agent-chat-preview sticky top-0 flex h-dvh min-w-0 flex-col bg-background"
        >
          {!floating && (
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
                  toggle();
                  return;
                }
                const restored = Math.max(240, next);
                setWidth(restored);
                savePanePreference("agent-chat-width", String(restored));
              }}
            />
          )}
          <Activity mode={collapsed && suspended ? "hidden" : "visible"}>
            <div className="agent-chat-body flex min-h-0 flex-1 flex-col">
              <div className="agent-chat-toolbar gap-1">
                <h2
                  aria-label={title === "Coordinator" ? title : `${title} chat`}
                  className="flex min-w-0 flex-1 items-center gap-2 text-sm font-semibold"
                >
                  <AgentAvatar
                    account={{
                      displayName: title,
                      avatarSeed: `${userId}:${title}`,
                      avatarVersion: 1,
                    }}
                  />
                  {floating ? (
                    <ActionTooltip label="Drag to a corner or use arrow keys">
                      <button
                        type="button"
                        className="pip-move"
                        aria-label="Move agent chat"
                        data-action-tooltip=""
                        {...pip.move}
                      >
                        {title}
                      </button>
                    </ActionTooltip>
                  ) : (
                    <span className="truncate">{title}</span>
                  )}
                </h2>
                <div ref={setInfoSlot}>{(demo || content) && <ChatInfo />}</div>
                {glass && (
                  <Button
                    size="icon-sm"
                    variant="ghost"
                    aria-label={floating ? "Dock agent chat" : "Float agent chat"}
                    title={floating ? "Return chat to the sidebar" : "Open picture-in-picture"}
                    onClick={() => {
                      priorPosition.current = pane.current?.getBoundingClientRect();
                      setDetached(!floating);
                      savePanePreference("agent-chat-floating", String(!floating));
                    }}
                  >
                    {floating ? <DockChatIcon aria-hidden /> : <FloatChatIcon aria-hidden />}
                  </Button>
                )}
              </div>
              <ComposerReviews.Provider value={reviews}>
                <ChatInfoSlot.Provider value={infoSlot}>{conversation}</ChatInfoSlot.Provider>
              </ComposerReviews.Provider>
              {floating && (
                <ActionTooltip label="Drag or use arrow keys to resize">
                  <button
                    type="button"
                    className="pip-resize"
                    aria-label="Resize floating chat"
                    data-action-tooltip=""
                    {...pip.resize}
                  />
                </ActionTooltip>
              )}
            </div>
          </Activity>
        </aside>
      )}
    </>
  );
}
