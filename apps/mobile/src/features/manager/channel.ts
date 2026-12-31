import type { PersonalOsApiClient } from "@personal-os/api-client";
import type { Href } from "expo-router";
import type { ChatChannel } from "../../components/chat/voice";
import { turnOnPath } from "../settings/turn-on-path";

/** The chats this screen draws. Finances keeps its own transcript, with read marks and sources. */
export type ManagedChannel = Exclude<ChatChannel, "finances">;

type ChannelMessage = {
  id: string;
  text: string;
  direction: "inbound" | "outbound";
  /** When it was written. */
  at?: string | undefined;
  answeredBy?: string | null | undefined;
  recordRefs?: readonly { kind: string; id: string }[] | undefined;
};
export type ChannelPage = {
  ready: boolean;
  thinking: boolean;
  queued: number;
  nextCheckAt?: string | undefined;
  /** False when no agent is set up to answer a workspace's chat. */
  upkeepConnected?: boolean | undefined;
  before: string | null;
  messages: ChannelMessage[];
};

/** One page of a chat, in one shape whichever channel it comes from. */
export async function readChannel(
  api: PersonalOsApiClient,
  channel: ManagedChannel,
  timeZone: string,
  before: string | undefined,
): Promise<ChannelPage> {
  if (channel === "coordinator") {
    const page = await api.getManagerConversation(timeZone, before);
    return {
      ...page,
      messages: page.messages.map(({ id, text, direction, occurredAt }) => ({
        id,
        text,
        direction,
        at: occurredAt,
      })),
    };
  }
  const page =
    channel === "mail"
      ? await api.getManagerConversation(timeZone, before, "mail")
      : channel === "tasks"
        ? await api.getTasksChat(before)
        : await api.getCalendarChat(before);
  return {
    ready: true,
    thinking: false,
    ...page,
    before: page.before ?? null,
    messages: page.messages.map(({ createdAt, ...message }) => ({ ...message, at: createdAt })),
  };
}

export function sendToChannel(
  api: PersonalOsApiClient,
  channel: ManagedChannel,
  message: { id: string; text: string; recordOnly?: boolean },
) {
  if (channel === "tasks") return api.sendTasksChat(message.id, message.text);
  if (channel === "calendar") return api.sendCalendarChat(message.id, message.text);
  return api.postManagerMessage(
    channel === "mail" ? { id: message.id, text: message.text, workspace: "mail" } : message,
  );
}

/** Where the person connects the agent that answers this chat. */
export const channelSetup = (channel: ManagedChannel): Href =>
  channel === "coordinator" ? "/settings/agents" : turnOnPath([channel]);

const records = {
  task: { label: "Open task", icon: "tasks", pathname: "/task-editor", params: { kind: "task" } },
  reminder: {
    label: "Open reminder",
    icon: "notification",
    pathname: "/task-editor",
    params: { kind: "reminder" },
  },
  calendar_event: {
    label: "Open event",
    icon: "calendar",
    pathname: "/calendar-event",
    params: {},
  },
} as const;

/** The records a message points at that have a page to open. Other kinds are left out. */
export function channelRecords(message: Pick<ChannelMessage, "recordRefs">) {
  return (message.recordRefs ?? []).flatMap(({ kind, id }) => {
    if (!Object.hasOwn(records, kind)) return [];
    const { label, icon, pathname, params } = records[kind as keyof typeof records];
    return [{ key: `${kind}:${id}`, label, icon, href: { pathname, params: { ...params, id } } }];
  });
}
