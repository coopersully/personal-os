import { useState } from "react";
import {
  EventCard,
  EventCardBody,
  EventCardContent,
  EventCardTime,
  EventCardTitle,
} from "@/components/event-card";
import { Button } from "@/components/ui/button";
import { Item, ItemContent, ItemDescription, ItemTitle } from "@/components/ui/item";
import { Textarea } from "@/components/ui/textarea";
import type { LandingStory } from "./landing-stories";

export function PremiereMail({
  interactive,
  mail,
}: {
  interactive: boolean;
  mail: LandingStory["mail"];
}) {
  const [draft, setDraft] = useState(""),
    [editing, setEditing] = useState(false),
    [saved, setSaved] = useState("");
  return (
    <div className="premiere-records">
      <h4>Mail</h4>
      <details open>
        <summary>{mail.subject}</summary>
        <p>{mail.message}</p>
      </details>
      {interactive &&
        (editing ? (
          <form
            onSubmit={(e) => {
              e.preventDefault();
              if (draft.trim()) {
                setSaved(draft.trim());
                setEditing(false);
              }
            }}
          >
            <Textarea
              aria-label="Reply draft"
              required
              value={draft}
              onChange={(e) => setDraft(e.target.value)}
            />
            <Button size="sm" disabled={!draft.trim()}>
              Save draft
            </Button>
          </form>
        ) : (
          <>
            {saved && (
              <Item>
                <ItemContent>
                  <ItemTitle>Draft</ItemTitle>
                  <ItemDescription>{saved}</ItemDescription>
                </ItemContent>
              </Item>
            )}
            <Button size="sm" variant="outline" onClick={() => setEditing(true)}>
              {saved ? "Edit draft" : "Draft reply"}
            </Button>
          </>
        ))}
    </div>
  );
}

export function PremiereCalendar({
  interactive,
  calendar,
}: {
  interactive: boolean;
  calendar: LandingStory["calendar"];
}) {
  const { events, days } = calendar;
  const [day, setDay] = useState<0 | 1>(0);

  return (
    <div className="premiere-records">
      <h4>Calendar</h4>
      {interactive && (
        <div className="flex gap-1">
          {([0, 1] as const).map((i) => (
            <Button
              key={i}
              size="sm"
              aria-pressed={day === i}
              variant={day === i ? "secondary" : "ghost"}
              onClick={() => setDay(i)}
            >
              {days[i]}
            </Button>
          ))}
        </div>
      )}
      {(interactive ? [events[day]] : events).map(([title, time, where]) => (
        <EventCard key={title}>
          <EventCardContent>
            <EventCardTime>{time}</EventCardTime>
            <EventCardBody>
              <EventCardTitle>{title}</EventCardTitle>
              <p>{where}</p>
            </EventCardBody>
          </EventCardContent>
        </EventCard>
      ))}
    </div>
  );
}

export function PremiereFinances({ rows }: { rows: LandingStory["finances"]["rows"] }) {
  return (
    <div className="premiere-records">
      <h4>Transactions</h4>
      {rows.map(([name, amount, detail]) => (
        <details key={name}>
          <summary>
            {name} <span>{amount}</span>
          </summary>
          <p>{detail}</p>
        </details>
      ))}
    </div>
  );
}
