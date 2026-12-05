import { MessageBubble } from "../texting/message-bubble.js";
import { ExamplePortrait, exampleAgents } from "./example-agents.js";

export function ExampleConversation({
  workspace,
  messages,
}: {
  workspace: keyof typeof exampleAgents;
  messages: readonly { human: boolean; text: string }[];
}) {
  const name = exampleAgents[workspace].name;
  return (
    <div>
      <div className="mb-4 flex items-center gap-3">
        <ExamplePortrait workspace={workspace} />
        <div>
          <p className="font-semibold">{name}</p>
          <p className="text-sm text-muted-foreground">example agent conversation</p>
        </div>
      </div>
      <ol
        aria-label="Example conversation"
        className="flex min-w-0 flex-col gap-3 [overflow-wrap:anywhere]"
      >
        {messages.map(({ human, text }) => (
          <li key={text} className={human ? "flex justify-end" : "flex justify-start"}>
            <MessageBubble human={human}>
              <span className="sr-only">{human ? "You" : name}: </span>
              {text}
            </MessageBubble>
          </li>
        ))}
      </ol>
    </div>
  );
}
