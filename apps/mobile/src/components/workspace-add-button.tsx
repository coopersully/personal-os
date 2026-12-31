import { router, usePathname } from "expo-router";
import { Platform } from "react-native";
import { newNote } from "../features/notes/open";
import { RoundButton } from "./round-button";

const container = (kind: "list" | "project") => () =>
  router.push({ pathname: "/task-container", params: { kind } });
const add = {
  task: () =>
    router.push(
      Platform.OS === "web" ? { pathname: "/task-editor", params: { kind: "task" } } : "/task-new",
    ),
  list: container("list"),
  project: container("project"),
  habit: () => router.push("/task-habit"),
  goal: () => router.push("/task-goal"),
};
/** Everything the round + can add, whichever page it is on. */
const kinds = [
  { id: "task", label: "Task or reminder", icon: "tasks" },
  { id: "list", label: "List", icon: "views" },
  { id: "project", label: "Project", icon: "project" },
  { id: "habit", label: "Habit", icon: "refresh" },
  { id: "goal", label: "Goal", icon: "flag" },
] as const;

const addPage = () => newNote();
const addCollection = () => newNote({ kind: "collection" });

/** Contextual capture for Tasks and Notes. Mail owns its own Compose action. */
export function WorkspaceAddButton({
  browserOwnsTaskCapture = false,
}: {
  browserOwnsTaskCapture?: boolean;
} = {}) {
  const [, owner, page] = usePathname().split("/");
  const directory =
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
  const noun = record ?? directory ?? "task";
  // The browser task workspace owns capture in its active list or directory.
  if (browserOwnsTaskCapture && owner === "tasks" && !page) return null;
  // An opened project adds to itself, and only when it takes new work.
  if (owner === "tasks" && (page === "views" || page === "project")) return null;
  if (owner === "notes" && !["page", "trash", "templates", "import"].includes(page ?? ""))
    return (
      <RoundButton
        icon="add"
        workspace="notes"
        label={page === "collections" ? "New collection" : "New page"}
        hint="Opens it ready to write"
        onPress={page === "collections" ? addCollection : addPage}
        hold={[
          { id: "page", label: "Page", icon: "note", onPress: addPage },
          { id: "collection", label: "Collection", icon: "grid", onPress: addCollection },
        ]}
      />
    );
  if (owner !== "tasks") return null;
  return (
    <RoundButton
      icon="add"
      workspace="tasks"
      label={`Add ${noun}`}
      hint={noun === "task" ? "Create a task or reminder" : `Create a ${noun}`}
      onPress={add[noun]}
      hold={kinds.map(({ id, label, icon }) => ({ id, label, icon, onPress: add[id] }))}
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
