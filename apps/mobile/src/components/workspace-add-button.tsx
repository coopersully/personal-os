import { router, usePathname } from "expo-router";
import { Platform } from "react-native";
import { useAssistantBadge } from "../features/finances/conversation-unread";
import { RoundButton } from "./round-button";

/** Contextual capture for Tasks. Mail owns its own Compose action. */
export function WorkspaceAddButton({
  browserOwnsTaskCapture = false,
}: {
  browserOwnsTaskCapture?: boolean;
} = {}) {
  const [, owner, page] = usePathname().split("/");
  const container =
    owner === "tasks" && (page === "lists" || page === "projects")
      ? page === "lists"
        ? "list"
        : "project"
      : null;
  const record =
    owner === "tasks" && page === "habits"
      ? "habit"
      : owner === "tasks" && page === "goals"
        ? "goal"
        : null;
  const noun = record ?? container ?? "task";
  // The browser task workspace owns capture in its active list or directory.
  if (browserOwnsTaskCapture && owner === "tasks" && !page) return null;
  if (owner === "tasks" && page === "views") return null;
  if (owner !== "tasks") return null;
  return (
    <RoundButton
      icon="add"
      workspace="tasks"
      label={`Add ${noun}`}
      hint={noun === "task" ? "Create a task or reminder" : `Create a ${noun}`}
      onPress={() =>
        router.push(
          record
            ? record === "goal"
              ? "/task-goal"
              : "/task-habit"
            : container
              ? { pathname: "/task-container", params: { kind: container } }
              : { pathname: "/task-editor", params: { kind: "task" } },
        )
      }
    />
  );
}

/** Ask nohmi, from Today and every Finances page except the conversation itself. */
export function WorkspaceAskButton() {
  const [, owner, page] = usePathname().split("/");
  const unread = useAssistantBadge();
  if (Platform.OS !== "ios") return null;
  if (!owner)
    return (
      <RoundButton
        icon="comment"
        workspace="index"
        label="Ask nohmi"
        hint="Opens agent chat"
        onPress={() => router.push("/agent-chat")}
      />
    );
  if (owner !== "finances" || page === "assistant") return null;
  return (
    <RoundButton
      icon="comment"
      workspace="finances"
      label={unread ? `Ask about your finances, ${unread.label}` : "Ask about your finances"}
      hint="Opens the Finances conversation"
      badge={unread?.value}
      onPress={() => router.navigate("/finances/assistant")}
    />
  );
}
