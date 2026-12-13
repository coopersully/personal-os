import { splitDecisionReply, splitMailConversation } from "@personal-os/domain/texting";
import { managerWorkspaceLink } from "./workspace-link.js";

// Parse sender-owned metadata before rendering. A user-typed workspace marker is plain text.
export function chatMessageParts(text: string, mine: boolean, system = false) {
  const { destination, body: raw } =
    mine || system ? { destination: null, body: text } : managerWorkspaceLink(text);
  const attachment = mine && !system ? splitMailConversation(raw) : null;
  const { body, reference } = attachment?.tag
    ? { body: attachment.body, reference: null }
    : mine && !system
      ? splitDecisionReply(raw)
      : { body: raw, reference: null };
  return { body, reference, destination, attachment };
}

// Platform renderers supply semantic colors and the text/attachment primitives.
export function ChatBubble<T>({
  mine,
  ink,
  canvas,
  subtle,
  render,
}: {
  mine: boolean;
  ink: string;
  canvas: string;
  subtle: string;
  render: (
    style: {
      alignSelf: "flex-end" | "flex-start";
      borderRadius: number;
      paddingHorizontal: number;
      paddingVertical: number;
      backgroundColor: string;
    },
    textColor: string,
  ) => T;
}) {
  return render(
    {
      alignSelf: mine ? "flex-end" : "flex-start",
      paddingVertical: 8,
      paddingHorizontal: 12,
      borderRadius: 14,
      backgroundColor: mine ? ink : subtle,
    },
    mine ? canvas : ink,
  );
}
