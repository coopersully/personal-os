import { ChevronRightIcon } from "@/components/icons";
import { Button } from "@/components/ui/button";
import { Card, CardFooter, CardHeader } from "@/components/ui/card";
import { useState } from "react";
import { WorkspaceIcon } from "@/components/workspace-identity";
import { NativeSelect, NativeSelectOption } from "@/components/ui/native-select";
import { WorkspaceConversation } from "./workspace-conversation";
import { DeviceScreen } from "./device-screen.js";
import { type StoryId, stories, taskLists } from "./landing-stories";
import { PremiereCalendar, PremiereFinances, PremiereMail } from "./premiere-records.js";
import { PremiereTasks } from "./premiere-tasks.js";

const workspaces = ["tasks", "mail", "calendar", "finances"] as const;
const workspaceCopy = {
  tasks: { name: "Tasks", description: "Keep lists, set due dates, and see what’s still open." },
  mail: {
    name: "Mail",
    description: "Read a thread, edit a suggested reply, and choose when to send it.",
  },
  calendar: {
    name: "Calendar",
    description: "See work and personal plans together. Find the time between them.",
  },
  finances: {
    name: "Finances",
    description: "Track spending by category and see what’s left in your budget.",
  },
};

function WorkspacePreview({
  workspace,
  id,
  live,
  theme,
}: {
  workspace: (typeof workspaces)[number];
  id: StoryId;
  live: boolean;
  theme: string;
}) {
  const story = stories[id];
  const { name, description } = workspaceCopy[workspace];
  return (
    <section className="campaign-preview" id={workspace} aria-labelledby={`${workspace}-story`}>
      <Card className="workspace-block campaign-preview-copy">
        <CardHeader className="gap-2 p-0">
          <h3 className="title-with-icon" id={`${workspace}-story`}>
            <WorkspaceIcon workspace={workspace} size="title" />
            {name}
          </h3>
          <p>{description}</p>
        </CardHeader>
        <CardFooter className="mt-auto justify-end p-0">
          <a className="workspace-guide" href={`/docs/${workspace}/`}>
            {name} guide
            <ChevronRightIcon aria-hidden="true" className="size-4" />
          </a>
        </CardFooter>
      </Card>
      <WorkspaceConversation workspace={workspace} beat={story[workspace]} live={live} />
      <div className="workspace-block campaign-screen">
        <DeviceScreen workspace={workspace} alt={taskLists[id].title + " checklist"}>
          {workspace === "tasks" ? (
            live && <PremiereTasks id={id} theme={theme} />
          ) : workspace === "mail" ? (
            <PremiereMail mail={story.mail} interactive={live} />
          ) : workspace === "calendar" ? (
            <PremiereCalendar calendar={story.calendar} interactive={live} />
          ) : (
            <PremiereFinances rows={story.finances.rows} />
          )}
        </DeviceScreen>
      </div>
    </section>
  );
}

export function ProductPreviews({
  id,
  live,
  onNextExample,
}: {
  id: StoryId;
  live: boolean;
  onNextExample: () => void;
}) {
  const [theme, setTheme] = useState("light");
  return (
    <section id="workspaces" className="campaign-section" aria-labelledby="workspaces-heading">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h2 id="workspaces-heading">Your workspaces</h2>
        {live && (
          <div className="flex items-center gap-2">
            <Button variant="ghost" size="sm" onClick={onNextExample}>
              next example
            </Button>
            <NativeSelect
              aria-label="Workspace preview theme"
              value={theme}
              onChange={(e) => setTheme(e.target.value)}
            >
              <NativeSelectOption value="light">Paper</NativeSelectOption>
              <NativeSelectOption value="mid">Stone</NativeSelectOption>
              <NativeSelectOption value="dark">Graphite</NativeSelectOption>
            </NativeSelect>
          </div>
        )}
      </div>
      <div className="workspace-grid" data-nohmi-theme={theme}>
        {workspaces.map((workspace) => (
          <WorkspacePreview
            key={`${id}-${workspace}`}
            workspace={workspace}
            id={id}
            live={live}
            theme={theme}
          />
        ))}
      </div>
    </section>
  );
}
