import { useEffect, useState } from "react";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "../../components/ui/tabs.js";
import { MessageBubble } from "../texting/message-bubble.js";
import { DeviceScreen } from "./device-screen.js";
import { ExamplePortrait, exampleAgents } from "./example-agents.js";
import { PremiereCalendar, PremiereFinances, PremiereMail } from "./premiere-records.js";
import { PremiereTasks } from "./premiere-tasks.js";

const liveWorkspaces = {
  tasks: PremiereTasks,
  mail: PremiereMail,
  calendar: PremiereCalendar,
  finances: PremiereFinances,
};

const previews = [
  {
    workspace: "tasks",
    caption: "Get ready for opening night.",
    suggestion: "I’d check the projection before printing the programs.",
    alt: "Premiere checklist with four completed tasks and four remaining.",
  },
  {
    workspace: "mail",
    caption: "The cinema confirmed the booking.",
    suggestion: "The booking is confirmed. Shall I thank the cinema?",
    alt: "Cinema booking confirmation and the filmmaker’s reply.",
  },
  {
    workspace: "calendar",
    caption: "The final edit and opening night, in one week.",
    suggestion: "There’s an hour free before the screening for a final edit.",
    alt: "Calendar showing production sessions and opening night.",
  },
  {
    workspace: "finances",
    caption: "The grant came in. The crew is paid.",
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
  const { workspace, caption, suggestion, alt } = preview;
  const LiveScreen = liveWorkspaces[workspace];
  const src = `/brand/devices/${workspace}-premiere.jpg`;
  return (
    <div className="campaign-preview">
      <div className="campaign-preview-copy">
        <h3>{caption}</h3>
        <div className="flex items-start gap-3">
          <ExamplePortrait workspace={workspace} />
          <div className="grid min-w-0 gap-1">
            <span className="text-sm font-medium">{exampleAgents[workspace].name}</span>
            <MessageBubble human={false}>{suggestion}</MessageBubble>
          </div>
        </div>
        <a className="campaign-link" href={live ? `/docs/${workspace}/` : src}>
          {live ? `${workspace} guide` : `view ${workspace} screen`}
        </a>
      </div>
      <div className="campaign-screen">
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
    <section id="workspaces" className="campaign-section" aria-labelledby="workspaces-heading">
      <h2 id="workspaces-heading">The workspaces</h2>
      {interactive ? (
        <Tabs defaultValue="tasks">
          <TabsList aria-label="Workspace previews" className="my-4 h-11 max-w-full">
            {previews.map(({ workspace }) => (
              <TabsTrigger key={workspace} value={workspace} className="px-2 sm:px-4">
                {workspace}
              </TabsTrigger>
            ))}
          </TabsList>
          {previews.map((preview) => (
            <TabsContent
              forceMount
              className="data-[state=inactive]:hidden"
              key={preview.workspace}
              value={preview.workspace}
            >
              <WorkspacePreview preview={preview} live />
            </TabsContent>
          ))}
        </Tabs>
      ) : (
        <>
          <nav aria-label="Workspace guides" className="my-4 flex flex-wrap gap-4">
            {previews.map(({ workspace }) => (
              <a className="campaign-link" key={workspace} href={`/docs/${workspace}/`}>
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
