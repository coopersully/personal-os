import {
  EventCard,
  EventCardBody,
  EventCardContent,
  EventCardDescription,
  EventCardIndicator,
  EventCardTime,
  EventCardTitle,
} from "@/components/event-card";
import { CheckIcon, MailIcon } from "@/components/icons";
import { Badge } from "@/components/ui/badge";
import { Checkbox } from "@/components/ui/checkbox";
import {
  Item,
  ItemActions,
  ItemContent,
  ItemDescription,
  ItemGroup,
  ItemMedia,
  ItemTitle,
} from "@/components/ui/item";

import { ExampleConversation } from "./example-conversation.js";

const requests = {
  mail: [
    "Draft a thank-you to the cinema. Don’t send it yet.",
    "Draft ready in Mail. Please review the recipient and wording before sending.",
  ],
  tasks: [
    "Plan the remaining premiere tasks. Keep my deadlines unchanged.",
    "Suggested next: guest list, projection check, then final delivery. No deadlines changed.",
  ],
  calendar: [
    "Find an hour for the final edit. Show me before adding it.",
    "Thursday, 2–3 PM is free in your selected calendars. Ready for your review; no event created.",
  ],
  finances: [
    "Prepare next month’s production budget. Leave it for my approval.",
    "Proposal ready: $2,400 across production, venue, and reserve. Review the assumptions before activating.",
  ],
} as const;
export function GuideExample({
  workspace,
  kind,
}: {
  workspace: keyof typeof requests;
  kind: "manual" | "agent";
}) {
  if (kind === "agent")
    return (
      <ExampleConversation
        workspace={workspace}
        messages={[
          { human: true, text: requests[workspace][0] },
          { human: false, text: requests[workspace][1] },
        ]}
      />
    );
  if (workspace === "tasks")
    return (
      <ItemGroup aria-label="Example premiere checklist">
        <Item size="sm" variant="muted">
          <ItemMedia>
            <Checkbox checked disabled aria-label="Confirm venue booking, completed example" />
          </ItemMedia>
          <ItemContent>
            <ItemTitle>Confirm venue booking</ItemTitle>
            <ItemDescription>Premiere night · completed</ItemDescription>
          </ItemContent>
          <ItemActions>
            <CheckIcon aria-hidden="true" className="size-4" />
          </ItemActions>
        </Item>
        <Item size="sm" variant="muted">
          <ItemMedia>
            <Checkbox
              checked={false}
              disabled
              aria-label="Send the final guest list, incomplete example"
            />
          </ItemMedia>
          <ItemContent>
            <ItemTitle>Send the final guest list</ItemTitle>
            <ItemDescription>Premiere night · due Friday</ItemDescription>
          </ItemContent>
          <ItemActions>
            <Badge variant="secondary">Next</Badge>
          </ItemActions>
        </Item>
      </ItemGroup>
    );
  if (workspace === "calendar")
    return (
      <EventCard aria-label="Example calendar event">
        <EventCardContent>
          <EventCardTime>2–3 PM</EventCardTime>
          <EventCardIndicator />
          <EventCardBody>
            <EventCardTitle>Final edit</EventCardTitle>
            <EventCardDescription>Thursday, October 22 · studio</EventCardDescription>
            <EventCardDescription>Personal calendar · one hour reserved</EventCardDescription>
          </EventCardBody>
        </EventCardContent>
      </EventCard>
    );
  if (workspace === "mail")
    return (
      <ItemGroup aria-label="Example email draft">
        <Item variant="muted" size="sm">
          <ItemMedia variant="icon">
            <MailIcon aria-hidden="true" />
          </ItemMedia>
          <ItemContent>
            <ItemTitle>Thanks for a brilliant opening night</ItemTitle>
            <ItemDescription>To: Maya &lt;maya@example.com&gt;</ItemDescription>
          </ItemContent>
          <ItemActions>
            <Badge variant="secondary">Draft</Badge>
          </ItemActions>
        </Item>
        <div className="guide-draft-body">
          <p>Hi Maya,</p>
          <p>
            Thank you for hosting our premiere. The room, the projection, and your team made the
            night feel special.
          </p>
          <p>I’d love to discuss another screening.</p>
          <p>Alex</p>
        </div>
        <p className="text-xs text-muted-foreground">Saved as a draft · not sent</p>
      </ItemGroup>
    );
  return (
    <ItemGroup aria-label="Example budget review">
      <Item variant="muted" size="sm">
        <ItemContent>
          <ItemTitle>Next production</ItemTitle>
          <ItemDescription>Proposed monthly budget · not active</ItemDescription>
        </ItemContent>
        <ItemActions>
          <Badge variant="secondary">Needs your review</Badge>
        </ItemActions>
      </Item>
      {[
        ["Production", "$1,200"],
        ["Venue", "$800"],
        ["Reserve", "$400"],
      ].map(([label, amount]) => (
        <Item key={label} size="sm" variant="muted">
          <ItemContent>
            <ItemTitle>{label}</ItemTitle>
          </ItemContent>
          <ItemActions>{amount}</ItemActions>
        </Item>
      ))}
      <Item size="sm">
        <ItemContent>
          <ItemTitle>Total proposed</ItemTitle>
          <ItemDescription>
            Assumes $2,400 available; expected reimbursements excluded.
          </ItemDescription>
        </ItemContent>
        <ItemActions>$2,400</ItemActions>
      </Item>
    </ItemGroup>
  );
}
