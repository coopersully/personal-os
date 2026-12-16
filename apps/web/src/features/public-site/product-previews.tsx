import { useEffect, useRef, useState } from "react";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "../../components/ui/tabs.js";
import { MessageBubble } from "../texting/message-bubble.js";
import { DeviceScreen } from "./device-screen.js";
import { PremiereCalendar, PremiereFinances, PremiereMail } from "./premiere-records.js";
import { PremiereTasks } from "./premiere-tasks.js";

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

const liveWorkspaces = {
  tasks: PremiereTasks,
  mail: PremiereMail,
  calendar: PremiereCalendar,
  finances: PremiereFinances,
};

const previews = [
  {
    workspace: "tasks",
    voice: "Tasks",
    caption: "A list that ends.",
    suggestion: "I’d check the projection before printing the programs.",
    alt: "Premiere checklist with four completed tasks and four remaining.",
  },
  {
    workspace: "mail",
    voice: "Mail",
    caption: "Sorted before you look.",
    suggestion: "The booking is confirmed. Shall I thank the cinema?",
    alt: "Cinema booking confirmation and the filmmaker’s reply.",
  },
  {
    workspace: "calendar",
    voice: "Calendar",
    caption: "Time you can see.",
    suggestion: "There’s an hour free before the screening for a final edit.",
    alt: "Calendar showing production sessions and opening night.",
  },
  {
    workspace: "finances",
    voice: "Finances",
    caption: "Every charge filed.",
    suggestion: "The crew is paid. Want to set aside the remaining grant for next month?",
    alt: "Production budget with grant income and settled expenses.",
  },
] as const;

function WorkspacePreview({
  preview,
  live = false,
}: {
  preview: (typeof previews)[number];
  live?: boolean;
}) {
  const { workspace, voice, caption, suggestion, alt } = preview;
  const LiveScreen = liveWorkspaces[workspace];
  const src = `/brand/devices/${workspace}-premiere.jpg`;
  return (
    <div className="site-preview">
      <div className="site-preview__copy">
        <h3>{caption}</h3>
        <div className="grid min-w-0 justify-items-start gap-1">
          <span className="site-label">{voice}</span>
          <MessageBubble human={false}>{suggestion}</MessageBubble>
        </div>
        <a className="site-link" href={live ? `/docs/guide/#${workspace}` : src}>
          {live ? `${workspace} guide` : `view ${workspace} screen`}
        </a>
      </div>
      <div className="site-preview__screen">
        <DeviceScreen workspace={workspace} alt={alt}>
          {live && <LiveScreen />}
        </DeviceScreen>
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
        <Tabs defaultValue="tasks" className="w-full items-center gap-8">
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
                <WorkspacePreview preview={preview} live />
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
