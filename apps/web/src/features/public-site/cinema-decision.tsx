import { useEffect, useRef, useState } from "react";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import { SwipeDecisionCard } from "../reviews/swipe-decision-card.js";
import { MessageBubble } from "../texting/message-bubble.js";
import { ExamplePortrait, exampleAgents } from "./example-agents.js";
import type { LandingStory } from "./landing-stories";

export function StoryDecision({ decision }: { decision: LandingStory["decision"] }) {
  const replies = [...decision.replies, { label: "Write my own", body: "" }];
  const [active, setActive] = useState(0);
  const [drafts, setDrafts] = useState(replies.map((reply) => reply.body));
  const [editing, setEditing] = useState(false);
  const [result, setResult] = useState<"sent" | "deferred" | null>(null);
  const [ready, setReady] = useState(false);
  useEffect(() => setReady(true), []);
  const editor = useRef<HTMLTextAreaElement>(null);
  useEffect(() => {
    if (editing || active === replies.length - 1) editor.current?.focus();
  }, [editing, active, replies.length]);
  const body = drafts[active] ?? "";
  return (
    <div>
      <div className="mb-4 flex items-center gap-3">
        <ExamplePortrait workspace="mail" />
        <div>
          <p className="font-semibold">{exampleAgents.mail.name}</p>
          <p className="text-sm text-muted-foreground">Mail preview</p>
        </div>
      </div>
      {result ? (
        <div aria-live="polite" className="grid justify-items-start gap-3">
          <p className="text-sm">
            {result === "sent" ? "Reply sent in preview" : "Deferred until tomorrow in preview"}
          </p>
          {result === "sent" && <MessageBubble human>{body}</MessageBubble>}
          <Button
            size="sm"
            variant="outline"
            onClick={() => {
              setResult(null);
              setActive(0);
              setEditing(false);
              setDrafts(replies.map((reply) => reply.body));
            }}
          >
            Try again
          </Button>
        </div>
      ) : (
        <SwipeDecisionCard
          domain="mail"
          title={decision.title}
          summary={decision.summary}
          disabled={!ready}
          primary={{ label: "Send reply", disabled: !body.trim(), run: () => setResult("sent") }}
          secondary={{ label: "Tomorrow", run: () => setResult("deferred") }}
        >
          <fieldset disabled={!ready} className="grid min-w-0 gap-3 text-sm">
            <div>
              <strong>Why this needs you</strong>
              <p>{decision.reason}</p>
            </div>
            <p>
              <strong>Reply to </strong>
              {decision.to}
            </p>
            <fieldset aria-label="Reply choices" className="flex flex-wrap gap-2">
              {replies.map((reply, index) => (
                <Button
                  key={reply.label}
                  size="sm"
                  variant={active === index ? "secondary" : "outline"}
                  aria-pressed={active === index}
                  onClick={() => {
                    setActive(index);
                    setEditing(false);
                  }}
                >
                  {reply.label}
                </Button>
              ))}
            </fieldset>
            {editing || active === replies.length - 1 ? (
              <Textarea
                ref={editor}
                aria-label="Your reply"
                maxLength={16000}
                value={body}
                onChange={(event) =>
                  setDrafts(
                    drafts.map((draft, index) => (index === active ? event.target.value : draft)),
                  )
                }
              />
            ) : (
              <>
                <div className="whitespace-pre-wrap rounded-lg border p-3">{body}</div>
                <Button
                  variant="outline"
                  size="sm"
                  className="justify-self-start"
                  onClick={() => setEditing(true)}
                >
                  Edit entire reply
                </Button>
              </>
            )}
          </fieldset>
        </SwipeDecisionCard>
      )}
    </div>
  );
}
