import { useState } from "react";
import {
  EventCard,
  EventCardBody,
  EventCardContent,
  EventCardTime,
  EventCardTitle,
} from "@/components/event-card";
import { Button } from "@/components/ui/button";
import { Item, ItemContent, ItemDescription, ItemGroup, ItemTitle } from "@/components/ui/item";
import { Textarea } from "@/components/ui/textarea";
import { FinanceTransactionItem } from "../finances/transaction-item";
import { TransactionSummary } from "../finances/transaction-summary";
import { ThreadRow } from "../mail/thread-row";

export function PremiereMail() {
  const [reading, setReading] = useState(false);
  const [draft, setDraft] = useState(""),
    [editing, setEditing] = useState(false),
    [saved, setSaved] = useState("");
  const body = "Opening night is confirmed for Friday at 7 pm. See you at the cinema.";
  if (!reading)
    return (
      <div className="premiere-records">
        <h4>Mail</h4>
        <ThreadRow
          active={false}
          density="comfortable"
          select={() => setReading(true)}
          thread={{
            from: { name: "Maya", address: "maya@example.com" },
            subject: "Cinema booking",
            unread: !saved,
            starred: false,
            messageCount: 1,
            receivedAt: "2026-10-22T10:00:00Z",
            snippet: body,
          }}
        />
      </div>
    );
  return (
    <div className="premiere-records">
      <Button size="sm" variant="ghost" onClick={() => setReading(false)}>
        Back to inbox
      </Button>
      <h4>Cinema booking</h4>
      <Item>
        <ItemContent>
          <ItemTitle>Maya</ItemTitle>
          <ItemDescription>{body}</ItemDescription>
        </ItemContent>
      </Item>
      {editing ? (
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
      )}
    </div>
  );
}

const events = [
  ["Final edit", "2–3 pm", "Studio · Thursday"],
  ["Opening night", "7–9 pm", "Cinema · Friday"],
] as const;
export function PremiereCalendar() {
  const [day, setDay] = useState<0 | 1>(0);
  const [title, time, where] = events[day];
  return (
    <div className="premiere-records">
      <h4>Calendar</h4>
      <div className="flex gap-1">
        {([0, 1] as const).map((i) => (
          <Button
            key={i}
            size="sm"
            aria-pressed={day === i}
            variant={day === i ? "secondary" : "ghost"}
            onClick={() => setDay(i)}
          >
            {i === 0 ? "Thu 22" : "Fri 23"}
          </Button>
        ))}
      </div>
      <EventCard>
        <EventCardContent>
          <EventCardTime>{time}</EventCardTime>
          <EventCardBody>
            <EventCardTitle>{title}</EventCardTitle>
            <p>{where}</p>
          </EventCardBody>
        </EventCardContent>
      </EventCard>
    </div>
  );
}

const transactions = [
  {
    merchant: "Film grant",
    amount: 5000,
    direction: "income",
    description: "Production grant",
    date: "2026-10-20",
  },
  {
    merchant: "Crew payment",
    amount: 1200,
    direction: "expense",
    description: "Production",
    date: "2026-10-21",
  },
  {
    merchant: "Venue rental",
    amount: 600,
    direction: "expense",
    description: "Venue",
    date: "2026-10-22",
  },
] as const;

export function PremiereFinances() {
  const [selected, setSelected] = useState<(typeof transactions)[number]>();
  return (
    <div className="premiere-records">
      {selected ? (
        <>
          <Button size="sm" variant="ghost" onClick={() => setSelected(undefined)}>
            Back to transactions
          </Button>
          <h4>Transaction details</h4>
          <TransactionSummary transaction={{ ...selected, currencyCode: "USD", pending: false }} />
        </>
      ) : (
        <>
          <h4>Transactions</h4>
          <ItemGroup aria-label="Production transactions" className="gap-2">
            {transactions.map((transaction) => (
              <FinanceTransactionItem
                key={transaction.merchant}
                title={transaction.merchant}
                amount={transaction.amount}
                currencyCode="USD"
                direction={transaction.direction}
                description={transaction.description}
                actions={
                  <Button
                    variant="ghost"
                    size="sm"
                    aria-label={`View ${transaction.merchant}`}
                    onClick={() => setSelected(transaction)}
                  >
                    Details
                  </Button>
                }
              />
            ))}
          </ItemGroup>
        </>
      )}
    </div>
  );
}
