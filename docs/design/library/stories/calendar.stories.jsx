import React, { useState } from "react";
import {
  EventCard,
  EventCardBody,
  EventCardContent,
  EventCardDescription,
  EventCardIndicator,
  EventCardTime,
  EventCardTitle,
} from "@/components/event-card";
import {
  ResponsiveDialogContent as Content,
  ResponsiveDialog as Dialog,
  ResponsiveDialogTitle as Title,
} from "@/components/responsive-dialog";
import { DayTimeline } from "@/features/calendar/day-timeline";
import {
  DateJumpCard,
  EventLocationPicker,
  InlineEventComposer,
} from "@/features/calendar/floating-nav";
import { CalendarProfilePreferenceFields } from "@/features/calendar/profile-preference-fields";
import { FindingPanel } from "@/features/calendar/stewardship-page";
import { Reopen } from "./host";
export default { title: "Workspaces/Calendar", excludeStories: ["EventEditor"] };
function Jump() {
  const [date, set] = useState({ year: 2026, month: 12, day: 5 });
  return (
    <Reopen label="jump to date">
      {(close) => <DateJumpCard anchor={date} close={close} onNavigate={set} timeZone="UTC" />}
    </Reopen>
  );
}
export const DateJump = { render: Jump };
const calendar = {
  id: "studio",
  name: "Studio",
  isWritable: true,
  color: "#646864",
  accountId: "personal",
  provider: "google",
};
export function EventEditor({ close }) {
  return (
    <Dialog open onOpenChange={(open) => !open && close()}>
      <Content aria-describedby={undefined} className="calendar-editor-dialog sm:max-w-lg">
        <Title className="sr-only">Create event</Title>
        <InlineEventComposer
          calendars={[calendar]}
          user={{ timezone: "UTC" }}
          close={close}
          timeZone="UTC"
          draft={{ startsAt: "2026-12-05T10:00:00Z", endsAt: "2026-12-05T11:00:00Z" }}
        />
      </Content>
    </Dialog>
  );
}
export const Composer = {
  render: () => <Reopen label="new event">{(close) => <EventEditor close={close} />}</Reopen>,
};
const finding = {
  id: "overlap",
  summary: "Studio session overlaps with design review.",
  kind: "event_overlap",
  severity: "strained",
  status: "open",
  lastObservedAt: "2026-12-05T09:00:00Z",
};
export const Finding = {
  render: ({ clear = false }) => (
    <FindingPanel review={{ findings: clear ? [] : [finding] }} openFindingCount={clear ? 0 : 1} />
  ),
};
export const NoFindings = { ...Finding, args: { clear: true } };
function Preferences() {
  const [preferences, set] = useState({});
  return (
    <CalendarProfilePreferenceFields
      preferences={preferences}
      onChange={set}
      disabled={false}
      draft
      sourceIds={[calendar.id]}
    />
  );
}
export const PreferencesForm = { render: Preferences };
export const Location = {
  render: () => (
    <Reopen label="Add location">{(close) => <EventLocationPicker onDismiss={close} />}</Reopen>
  ),
};

export const Event = {
  render: () => (
    <EventCard>
      <EventCardContent>
        <EventCardTime>10 am</EventCardTime>
        <EventCardIndicator />
        <EventCardBody>
          <EventCardTitle>Saturday studio</EventCardTitle>
          <EventCardDescription>1 hour · North studio</EventCardDescription>
        </EventCardBody>
      </EventCardContent>
    </EventCard>
  ),
};

export const Timeline = {
  render: ({ events = [] }) => (
    <DayTimeline
      preview
      timeZone="UTC"
      currentTime={new Date("2026-12-05T10:35:00Z")}
      items={[
        {
          id: "studio",
          title: "Studio session",
          startsAt: "2026-12-05T10:00:00Z",
          endsAt: "2026-12-05T11:00:00Z",
        },
        {
          id: "walk",
          title: "Walk home",
          startsAt: "2026-12-05T11:00:00Z",
          endsAt: "2026-12-05T11:30:00Z",
        },
        ...events,
      ]}
      renderItem={(item, style) => (
        <li key={item.id} style={style} className="calendar-timeline-event is-readonly">
          <strong>{item.title}</strong>
        </li>
      )}
    />
  ),
};
