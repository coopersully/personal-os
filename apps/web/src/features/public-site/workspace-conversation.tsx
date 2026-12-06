import { useState } from "react";
import { Button } from "@/components/ui/button";
import type { WorkspaceId } from "@/components/workspace-identity";
import { MessageBubble } from "../texting/message-bubble";
import { ExamplePortrait, exampleAgents } from "./example-agents";
import type { Beat } from "./landing-stories";

export function WorkspaceConversation({
  workspace,
  beat,
  live,
}: {
  workspace: WorkspaceId;
  beat: Beat;
  live: boolean;
}) {
  const [phase, setPhase] = useState<"question" | "answer" | "done">("question");
  const [activated, setActivated] = useState(false);
  const name = exampleAgents[workspace].name;
  return (
    <div className="workspace-block campaign-agent" data-live={live} data-activated={activated}>
      <div className="campaign-agent-message">
        <div className="flex items-center gap-2">
          <ExamplePortrait workspace={workspace} size={32} />
          <span className="text-sm font-medium">{name}</span>
        </div>
        <div className="campaign-exchange" aria-live="polite">
          <MessageBubble human={false}>{beat.suggestion}</MessageBubble>
          {phase !== "question" && (
            <div className="campaign-new-message justify-self-end">
              <MessageBubble human>{beat.question}</MessageBubble>
            </div>
          )}
          {phase === "done" ? (
            <div className="campaign-new-message justify-self-start">
              <MessageBubble human={false}>{beat.answer}</MessageBubble>
            </div>
          ) : (
            <div
              key={phase}
              aria-hidden="true"
              className={
                phase === "question"
                  ? "campaign-typing justify-self-end"
                  : "campaign-typing justify-self-start"
              }
              onAnimationEnd={(event) => {
                if (
                  event.target === event.currentTarget &&
                  event.animationName === "campaign-typing-turn"
                ) {
                  setPhase(phase === "question" ? "answer" : "done");
                }
              }}
            >
              <MessageBubble human={phase === "question"}>
                <span className="campaign-typing-dots">
                  <i />
                  <i />
                  <i />
                </span>
              </MessageBubble>
            </div>
          )}
        </div>
      </div>
      {live && (
        <Button
          variant="ghost"
          className="campaign-play"
          aria-label={`Conversation with ${name}`}
          onClick={() => setActivated(true)}
        />
      )}
    </div>
  );
}
