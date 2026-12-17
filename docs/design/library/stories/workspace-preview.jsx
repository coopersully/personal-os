import React, { useState } from "react";
import { CalendarPage, EventDialog } from "@/app";
import { WorkspaceIcon, workspaceIdentities } from "@/components/workspace-identity";
import {
  CalendarAppBarControls,
  CalendarAppBarIdentity,
} from "@/features/calendar/workspace-header";
import { FinanceSpendingPage } from "@/features/finances/spending-page";
import { MailPage } from "@/features/mail/mail";
import { MailAppBarTitle } from "@/features/mail/workspace-header";
import { studioCalendar } from "./offline-api";

const user = { email: "me@example.com", timezone: "UTC", planningTimezone: "UTC" };
function Schedule() {
  const [editor, setEditor] = useState(null);
  const [todaySnap, setTodaySnap] = useState(0);
  return (
    <>
      <div className="flex flex-wrap items-center justify-between gap-1">
        <CalendarAppBarIdentity user={user} workspaceSwitcher={null} />
        <CalendarAppBarControls
          user={user}
          accounts={null}
          onToday={() => setTodaySnap((n) => n + 1)}
        />
      </div>
      <CalendarPage user={user} todaySnap={todaySnap} setEditor={setEditor} />
      {editor?.kind === "event" && (
        <EventDialog
          user={user}
          calendars={[studioCalendar]}
          event={editor.event}
          draft={editor.draft}
          close={() => setEditor(null)}
        />
      )}
    </>
  );
}
const pages = { mail: MailPage, calendar: Schedule, finances: FinanceSpendingPage };
export function WorkspacePreview({ workspace }) {
  const Page = pages[workspace];
  return (
    <div className="workspace-story">
      <header className="flex items-center gap-2">
        <WorkspaceIcon workspace={workspace} size="sm" />
        {workspace === "mail" ? (
          <MailAppBarTitle />
        ) : (
          <strong>
            {workspace === "finances" ? "Spending" : workspaceIdentities[workspace].label}
          </strong>
        )}
      </header>
      <div className="workspace-story-page">
        <Page user={user} />
      </div>
    </div>
  );
}
