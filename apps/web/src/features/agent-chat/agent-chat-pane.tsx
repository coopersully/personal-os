import { type ReactNode, useState } from "react";
import { PanelLeftIcon, SparklesIcon } from "@/components/icons";
import { SidebarCollapseHandle } from "@/components/sidebar-collapse-handle";
import { Button } from "@/components/ui/button";
import { Sheet, SheetContent, SheetTitle, SheetTrigger } from "@/components/ui/sheet";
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

export function AgentChatPane({
  content,
  userId,
  timeZone,
  demo,
}: {
  content?: ReactNode;
  userId: string;
  timeZone: string;
  demo: boolean;
}) {
  const compact = useMediaQuery("(max-width: 900px)");
  const [open, setOpen] = useState(false);
  const [collapsed, setCollapsed] = useState(
    () => readPanePreference("agent-chat-hidden") === "true",
  );
  const [width, setWidth] = useState(() =>
    Math.max(240, Math.min(560, Number(readPanePreference("agent-chat-width")) || 320)),
  );
  const toggle = () => {
    savePanePreference("agent-chat-hidden", String(!collapsed));
    setCollapsed(!collapsed);
  };
  const conversation = (
    <div className="relative isolate flex min-h-0 flex-1 flex-col px-4">
      {content ??
        (demo ? (
          <DemoConversation userId={userId} timeZone={timeZone} />
        ) : (
          <LiveConversation userId={userId} timeZone={timeZone} embedded />
        ))}
    </div>
  );
  if (compact)
    return (
      <Sheet open={open} onOpenChange={setOpen}>
        <SheetTrigger asChild>
          <Button
            className="fixed bottom-24 right-3 z-20"
            variant="secondary"
            aria-label="Open agent chat"
          >
            <SparklesIcon />
            Chat
          </Button>
        </SheetTrigger>
        <SheetContent className="gap-0 pt-12" aria-describedby={undefined}>
          <SheetTitle className="sr-only">Agent chat</SheetTitle>
          {conversation}
        </SheetContent>
      </Sheet>
    );
  if (collapsed)
    return (
      <aside className="agent-chat-preview sticky top-0 p-1 self-start">
        <Button variant="ghost" size="icon" onClick={toggle} aria-label="Open agent chat">
          <SparklesIcon />
        </Button>
      </aside>
    );
  return (
    <aside
      id="agent-chat-pane"
      style={{ width: `min(${width}px, 38vw)` }}
      aria-label="Agent chat"
      className="agent-chat-preview sticky top-0 flex h-dvh min-w-0 flex-col bg-background"
    >
      <SidebarCollapseHandle
        className="agent-chat-resize"
        reversed
        controls="agent-chat-pane"
        label="Resize agent chat"
        collapsedWidth={240}
        expandedWidth={560}
        width={width}
        onResize={(next, persist) => {
          setWidth(next);
          if (persist) savePanePreference("agent-chat-width", String(next));
        }}
      />
      <h2 className="flex h-[3.25rem] shrink-0 items-center gap-2 px-4 text-sm font-semibold">
        <SparklesIcon className="size-4" />
        Agent chat
        <Button
          className="ml-auto text-muted-foreground"
          variant="ghost"
          size="icon-sm"
          aria-label="Hide agent chat"
          title="Hide agent chat"
          onClick={toggle}
        >
          <PanelLeftIcon aria-hidden="true" className="rotate-180" />
        </Button>
      </h2>
      {conversation}
    </aside>
  );
}
