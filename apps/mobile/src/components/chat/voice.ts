import type { SpecialistWorkspace } from "@personal-os/domain";
import { inOwnApp } from "../../navigation/app-words";
import { workspaceTile } from "../../navigation/workspace-palette";
import type { useTheme } from "../../theme";
import type { IconName } from "../icons";

/** Every chat in nohmi: the coordinator's, which speaks as nohmi, and one for each workspace. */
export type ChatChannel = "coordinator" | SpecialistWorkspace;

type Voice = {
  name: string;
  icon: IconName;
  tile: readonly [string, string];
  /** The first screen's words and the message field's hint. */
  ask: string;
  /** Questions a tap puts in the message field. Each one only reads; none changes a record. */
  starters: readonly [string, string, string];
};

/** What differs between chats. Everything else about how they look and behave is shared. */
export const chatVoices: Record<ChatChannel, Voice> = {
  coordinator: {
    name: "nohmi",
    icon: "agent",
    tile: workspaceTile.index,
    ask: "Ask about your day",
    starters: ["What needs me today?", "What changed since yesterday?", "What’s coming up?"],
  },
  mail: {
    name: "Mail",
    icon: "mail",
    tile: workspaceTile.mail,
    ask: "Ask about your mail",
    starters: ["What needs a reply?", "What came in today?", "Who am I waiting on?"],
  },
  tasks: {
    name: "Tasks",
    icon: "tasks",
    tile: workspaceTile.tasks,
    ask: "Ask about your tasks",
    starters: ["What should I do first?", "What’s overdue?", "What can wait?"],
  },
  calendar: {
    name: "Calendar",
    icon: "calendar",
    tile: workspaceTile.calendar,
    ask: "Ask about your calendar",
    starters: ["When am I free this week?", "What’s on tomorrow?", "Does anything clash?"],
  },
  finances: {
    name: "Finances",
    icon: "finances",
    tile: workspaceTile.finances,
    ask: "Ask about your money",
    starters: ["What can I spend this week?", "Where did my money go?", "Which bills are coming?"],
  },
};

/** Who a message goes to, for the field's accessible name. */
export const chatRecipient = (channel: ChatChannel) =>
  inOwnApp(channel, "your agent", chatVoices[channel].name);

/** The person's bubbles and the send button: the workspace's color, or ink for nohmi. */
export function chatTint(theme: ReturnType<typeof useTheme>, channel: ChatChannel) {
  return channel === "coordinator"
    ? { fill: theme.ink, ink: theme.canvas }
    : { fill: theme[channel], ink: theme.white };
}
