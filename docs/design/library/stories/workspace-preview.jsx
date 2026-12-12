import React, { useState } from "react";
import { Button } from "@/components/ui/button";
import { WorkspaceIcon, workspaceIdentities } from "@/components/workspace-identity";
import { Reader, ThreadRow } from "@/features/mail/mail";
import * as calendar from "./calendar.stories";
import * as finances from "./finances.stories";
import f from "./mail-fixtures.json";
import { previewEvents } from "./offline-api";

const threads = [
  f.thread,
  {
    ...f.thread,
    id: "paper",
    subject: "Paper order",
    snippet: "Your order arrives on Friday.",
    bodyText: "Your order arrives on Friday.",
    messageCount: 1,
  },
];
function Inbox() {
  const [selected, select] = useState(null);
  return selected ? (
    <div className="mail-workspace--reader">
      <Button variant="ghost" size="sm" onClick={() => select(null)}>
        Back to inbox
      </Button>
      <div className="mail-reader">
        <Reader
          thread={selected}
          messages={selected === f.thread ? f.messages : []}
          timeZone="UTC"
        />
      </div>
    </div>
  ) : (
    <div className="mail-workspace--list">
      <div className="mail-thread-list">
        {threads.map((thread) => (
          <ThreadRow
            key={thread.id}
            thread={thread}
            active={false}
            density="comfortable"
            select={() => select(thread)}
          />
        ))}
      </div>
    </div>
  );
}
function Schedule() {
  const [editing, set] = useState(false);
  const Timeline = calendar.Timeline.render;
  const Editor = calendar.EventEditor;
  return (
    <>
      <Button size="sm" variant="outline" onClick={() => set(true)}>
        New event
      </Button>
      <Timeline
        events={previewEvents().filter((event) => event.startsAt.startsWith("2026-12-05"))}
      />
      {editing && <Editor close={() => set(false)} />}
    </>
  );
}
function Spending() {
  const Summary = finances.Summary.render;
  return <Summary />;
}
const workspaces = { mail: Inbox, calendar: Schedule, finances: Spending };
export function WorkspacePreview({ workspace }) {
  const View = workspaces[workspace];
  return (
    <div className="grid min-w-0 gap-4">
      <header className="flex items-center gap-2">
        <WorkspaceIcon workspace={workspace} size="sm" />
        <strong>{workspaceIdentities[workspace].label}</strong>
      </header>
      <View />
    </div>
  );
}
