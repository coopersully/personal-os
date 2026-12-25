import { router, usePathname } from "expo-router";
import { Platform } from "react-native";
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
  // An opened project adds to itself, and only when it takes new work.
  if (owner === "tasks" && (page === "views" || page === "project")) return null;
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
              : Platform.OS === "web"
                ? { pathname: "/task-editor", params: { kind: "task" } }
                : "/task-new",
        )
      }
    />
  );
}

/** Ask nohmi, from Today. Finances has the same button in its tab bar. */
export function WorkspaceAskButton() {
  if (usePathname() !== "/" || Platform.OS !== "ios") return null;
  return (
    <RoundButton
      icon="comment"
      workspace="index"
      label="Ask nohmi"
      hint="Opens agent chat"
      onPress={() => router.push("/agent-chat")}
    />
  );
}
