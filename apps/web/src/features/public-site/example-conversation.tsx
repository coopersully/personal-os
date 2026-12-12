import { MessageBubble } from "../texting/message-bubble.js";

const voices = { tasks: "Tasks", mail: "Mail", calendar: "Calendar", finances: "Finances" };

/** Public examples speak as the workspace, the one voice a person sees in the product. */
export function ExampleConversation({
  workspace,
  messages,
}: {
  workspace: keyof typeof voices;
  messages: readonly { human: boolean; text: string }[];
}) {
  const name = voices[workspace];
  return (
    <div>
      <p className="site-label mb-4">{name} · example conversation</p>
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
