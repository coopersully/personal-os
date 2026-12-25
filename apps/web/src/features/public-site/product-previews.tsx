import { useEffect, useRef, useState } from "react";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "../../components/ui/tabs.js";
import { MessageBubble } from "../texting/message-bubble.js";
import { type AppScreen, DeviceScreen } from "./device-screen.js";

const workspaceNames = ["mail", "tasks", "calendar", "finances"] as const;

function WorkspaceHeadline() {
  const [index, setIndex] = useState(0);
  const [width, setWidth] = useState<number>();
  const word = useRef<HTMLSpanElement>(null);
  // biome-ignore lint/correctness/useExhaustiveDependencies: each word mounts a new observed element.
  useEffect(() => {
    const node = word.current;
    if (!node || typeof ResizeObserver === "undefined") return;
    const observer = new ResizeObserver(([entry]) => setWidth(entry?.contentRect.width));
    observer.observe(node);
    return () => observer.disconnect();
  }, [index]);
  return (
    <h2 id="workspaces-heading" className="site-stage__title">
      <span className="sr-only">Your workspaces in one place.</span>
      <span className="site-stage__subject" aria-hidden="true">
        Your{" "}
        <span className="site-stage__words" style={{ width }}>
          <span
            key={index}
            ref={word}
            onAnimationEnd={() => setIndex((i) => (i + 1) % workspaceNames.length)}
          >
            {workspaceNames[index]}
          </span>
        </span>
        <span>in one place.</span>
      </span>
    </h2>
  );
}

type Preview = {
  workspace: "today" | "mail" | "calendar" | "tasks" | "finances";
  voice: string;
  caption: string;
  suggestion: string;
  screens: readonly [main: AppScreen, detail: AppScreen];
  alt: string;
};

const previews: readonly [Preview, ...Preview[]] = [
  {
    workspace: "today",
    voice: "Today",
    caption: "Your day in a sentence.",
    suggestion: "Dana is still waiting on the lease. I put it at the top.",
    screens: ["today", "today-midday"],
    alt: "Today in the morning and again before lunch, with the letters and tasks that need you.",
  },
  {
    workspace: "mail",
    voice: "Mail",
    caption: "Sorted before you look.",
    suggestion: "Only Dana needs a reply. I drafted one.",
    screens: ["mail", "mail-decisions"],
    alt: "Mail with one letter to answer, and a short stack of filing decisions.",
  },
  {
    workspace: "calendar",
    voice: "Calendar",
    caption: "Time you can see.",
    suggestion: "Leave by 10:10 for Studio 3. You’re free from lunch until 3:00.",
    screens: ["calendar", "calendar-day"],
    alt: "Calendar with the next event and its leave-by time, and the same day hour by hour.",
  },
  {
    workspace: "tasks",
    voice: "Tasks",
    caption: "A list that ends.",
    suggestion: "Renew your passport first. It takes about 20 minutes.",
    screens: ["tasks", "tasks-goals"],
    alt: "Tasks with five of eight done today, and a goal to save for a car by December.",
  },
  {
    workspace: "finances",
    voice: "Finances",
    caption: "Know if you’re okay.",
    suggestion: "You can spend $180 a day until payday and still cover the bills.",
    screens: ["finances", "finances-spending"],
    alt: "Finances with what’s left to spend by payday, and this month’s spending by bucket.",
  },
];

function WorkspacePreview({ preview }: { preview: Preview }) {
  const { workspace, voice, caption, suggestion, screens, alt } = preview;
  return (
    <div className="site-preview">
      <div className="site-preview__copy">
        <h3>{caption}</h3>
        <div className="grid min-w-0 justify-items-start gap-1">
          <span className="site-label">{voice}</span>
          <MessageBubble human={false}>{suggestion}</MessageBubble>
        </div>
        <a className="site-link" href={`/docs/guide/#${workspace}`}>
          {workspace} guide
        </a>
      </div>
      <div className="site-preview__screens">
        <DeviceScreen screen={screens[0]} alt={alt} />
        <DeviceScreen screen={screens[1]} alt="" />
      </div>
    </div>
  );
}

export function ProductPreviews() {
  const [interactive, setInteractive] = useState(false);
  useEffect(() => setInteractive(true), []);
  return (
    <section
      id="workspaces"
      className="site-tile site-workspaces"
      aria-labelledby="workspaces-heading"
    >
      <div className="site-heading">
        <p className="site-label">the workspaces</p>
        <WorkspaceHeadline />
      </div>
      {interactive ? (
        <Tabs defaultValue="today" className="w-full items-center gap-8">
          <TabsList aria-label="Workspace previews" className="h-11 max-w-full">
            {previews.map(({ workspace }) => (
              <TabsTrigger key={workspace} value={workspace} className="px-2 sm:px-4">
                {workspace}
              </TabsTrigger>
            ))}
          </TabsList>
          <div className="site-preview-panels">
            {previews.map((preview) => (
              <TabsContent
                forceMount
                className="w-full data-[state=inactive]:hidden"
                key={preview.workspace}
                value={preview.workspace}
              >
                <WorkspacePreview preview={preview} />
              </TabsContent>
            ))}
          </div>
        </Tabs>
      ) : (
        <>
          <nav aria-label="Workspace guides" className="flex flex-wrap justify-center gap-6">
            {previews.map(({ workspace }) => (
              <a className="site-link" key={workspace} href={`/docs/guide/#${workspace}`}>
                {workspace}
              </a>
            ))}
          </nav>
          <WorkspacePreview preview={previews[0]} />
        </>
      )}
    </section>
  );
}
